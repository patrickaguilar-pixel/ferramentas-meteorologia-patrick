/*
 * Reservatórios · modo MANUAL (EM TESTE) — v4, 10/12/2026 (Patrick/Claude)
 *
 * Pedido do Patrick (10/12): "repense completamente a parte manual: 2 grandes abas, Automático e Manual; o Manual com a opção
 * de importar um mapa de chuva/tendência (adaptado à nossa realidade) e a opção de desenhar à mão, para todas as
 * sub-categorias (reservatórios, tendência, acumulados, barragens), extremamente profissional, nada quebrado".
 * Decisões (respostas do Patrick): Automático e Manual lado a lado, com as MESMAS sub-abas; o importado vira áreas EDITÁVEIS;
 * escala escolhida por mapa (padrão = 5 faixas da Tendência; opção 12 faixas em mm); partida em branco ou pelo PNG da Chuva
 * (sem "começar do automático").
 *
 *   Topo da página: seletor AUTOMÁTICO | MANUAL. As sub-abas (Reservatórios · Week 1, Tendência · Week 1 + Week 2,
 *   Acumulados, Barragens e municípios) são as mesmas; no Manual cada uma abre o espaço de trabalho manual:
 *     - um mapa por produto da sub-aba (Week 1 | Week 2; 24 h | 3 dias | 5 dias), cada um com período e escala próprios;
 *     - editor de áreas da ferramenta Chuva (cópia exata de criarEditorAreas e das bordas suaves de chuva/app-drive.js):
 *       desenhar por cliques, Pincel, clicar na área para editar/mover/trocar a faixa/excluir, Ctrl+Z, Esc, Enter;
 *     - "Importar PNG da Chuva": lê o mapa da Chuva/Tendência (layout padrão, 3508 × 2480) pela cor, e transforma cada faixa
 *       em áreas aninhadas (a faixa maior por cima), que entram no editor como qualquer área desenhada; a imagem pode
 *       ficar por baixo do mapa de trabalho, para conferir;
 *     - à direita, o mapa final de cada produto da sub-aba no layout padrão; abaixo, a tabela (reservatórios, mesorregiões
 *       por período, barragens ou município) e o CSV. PNG e CSV pelo OPÇÕES DE SALVAMENTO, como nas outras abas.
 *   Tudo fica guardado neste navegador (áreas, datas, escalas, opções); a imagem importada não.
 * Usa só leitura de window.RESERV_API (app.js), GEO (previsao/data/geo.js), LayoutMapa e as bibliotecas de assets/lib.
 * O app.js e as páginas automáticas não mudam de comportamento (só a escolha do modo intercepta o clique nas sub-abas).
 */
(function () {
  'use strict';
  var API = window.RESERV_API;
  if (!API || document.getElementById('manual')) return;
  var BASE = window.BASE_DADOS || '../';
  var V = ((document.currentScript && document.currentScript.src || '').match(/[?&]v=([^&]+)/) || [])[1] || '';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MEM = 'reserv-manual-v4', MEM_MODO = 'reserv-modo';
  var COR_NIVEL = { 3: '#d7191c', 2: '#fd8d3c', 1: '#ffd92f' };   // mesmas cores da aba Barragens
  var ANM = null, ANM_DATA = '', MUNS = null;

  /* ======================= produtos de cada sub-aba ======================= */
  var SUBS = {
    reserv: { nome: 'Reservatórios · Week 1', tabela: 'reserv', arq: 'Reservatorios',
      mapas: [{ id: 'reserv', rotulo: 'Week 1', datas: ['resStart', 'resEnd'], dias: [0, 6], arq: 'Reservatorios_Week1' }] },
    weekly: { nome: 'Tendência · Week 1 + Week 2', tabela: 'meso', arq: 'Tendencia',
      mapas: [{ id: 'w1', rotulo: 'Week 1', datas: ['wk1Start', 'wk1End'], dias: [0, 6], arq: 'Tendencia_Week1' },
              { id: 'w2', rotulo: 'Week 2', datas: ['wk2Start', 'wk2End'], dias: [7, 13], arq: 'Tendencia_Week2' }] },
    accum: { nome: 'Acumulados · 24h / 3 dias / 5 dias', tabela: 'meso', arq: 'Acumulados',
      mapas: [{ id: 'a24', rotulo: '24 h', datas: ['a24Start', 'a24End'], dias: [0, 0], arq: 'Acumulado_24h' },
              { id: 'a72', rotulo: '3 dias', datas: ['a72Start', 'a72End'], dias: [0, 2], arq: 'Acumulado_3dias' },
              { id: 'a120', rotulo: '5 dias', datas: ['a120Start', 'a120End'], dias: [0, 4], arq: 'Acumulado_5dias' }] },
    barr: { nome: 'Barragens e municípios', tabela: 'barr', arq: 'Barragens',
      mapas: [{ id: 'barr', rotulo: 'Mapa', datas: null, dias: [0, 2], arq: 'Barragens' }] }
  };
  function mapaCfg(id) { var r = null; Object.keys(SUBS).forEach(function (k) { SUBS[k].mapas.forEach(function (m) { if (m.id === id) r = m; }); }); return r; }

  /* ======================= escalas ======================= */
  // 5 faixas da Tendência (chuva/app-drive.js, LEVELS): mesmas cores e transparências
  var TEND = [
    { id: 'nao_significativa', fill: '#A7E3F0', stroke: '#7CC3D3', label: 'Chuva Não Significativa', opacity: 0.5 },
    { id: 'baixo', fill: '#28E3F0', stroke: '#20B7C0', label: '20–40 mm', opacity: 0.6 },
    { id: 'medio', fill: '#21ADF3', stroke: '#178BC4', label: '40–60 mm', opacity: 0.7 },
    { id: 'alto', fill: '#0E6DFA', stroke: '#0B57C8', label: '60–80 mm', opacity: 0.8 },
    { id: 'muitoalto', fill: '#191EB4', stroke: '#111579', label: 'Acima de 80 mm', opacity: 0.9 }];
  TEND.forEach(function (l, i) { l.rank = i; l.escala = 'tend'; l.ed = l.opacity; });
  var BASE_TEND = { fill: '#ecf4f5', label: 'Sem Previsão de Chuvas' };
  // 12 faixas em mm: as mesmas dos mapas automáticos (legenda padrão, cores da ferramenta), opacas no mapa final
  var MM = [], BASE_MM = null;
  function escuro(h, f) { var c = rgb(h); return '#' + c.map(function (v) { return ('0' + Math.round(v * f).toString(16)).slice(-2); }).join(''); }
  function montarMM() {
    var e = API.escalaPadrao ? API.escalaPadrao() : API.escala();
    MM = e.labels.map(function (lb, i) { return { id: 'mm' + i, rank: i, escala: 'mm', fill: e.cores[i], stroke: escuro(e.cores[i], 0.72), label: lb.replace(/\s*-\s*/, '–') + ' mm', opacity: 1, ed: 0.72 }; });
    BASE_MM = { fill: MM[0].fill, label: MM[0].label };
  }
  function niveisDe(esc_) { return esc_ === 'mm' ? MM : TEND; }
  function paleta(esc_) { return esc_ === 'mm' ? MM.slice(1) : TEND; }      // "0–10 mm" é o fundo: não se desenha
  function baseDe(esc_) { return esc_ === 'mm' ? BASE_MM : BASE_TEND; }
  function nivel(id) { var r = null; TEND.concat(MM).forEach(function (l) { if (l.id === id) r = l; }); return r; }
  function styleFor(l) { return { color: l.stroke, weight: 1.5, fillColor: l.fill, fillOpacity: l.ed }; }

  /* ======================= estado (guardado neste navegador) ======================= */
  var hoje = function () { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); };
  function somaDias(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  var EST = { mapas: {}, opc: {} };
  function lerMem() { try { var o = JSON.parse(localStorage.getItem(MEM) || 'null'); if (o && o.mapas && o.opc) EST = o; } catch (e) { } }
  function gravar() { try { localStorage.setItem(MEM, JSON.stringify(EST)); } catch (e) { } }
  function M(id) {
    var m = EST.mapas[id] || (EST.mapas[id] = { escala: 'tend', areas: [], titulo: '' });
    var c = mapaCfg(id), h = hoje();
    if (!m.de || m.de < h) {   // período: o da aba automática (se for de hoje em diante) ou o padrão do produto
      var de = c.datas && API.datas(c.datas[0]), ate = c.datas && API.datas(c.datas[1]);
      if (!de || !ate || de < h) { de = somaDias(h, c.dias[0]); ate = somaDias(h, c.dias[1]); }
      m.de = de; m.ate = ate;
    }
    return m;
  }
  function O(sub) {
    return EST.opc[sub] || (EST.opc[sub] = { fonte: 'Análise do meteorologista', cidades: true, pontos: true, prod: 'barragens', mun: 'Brumadinho', nv: [3, 2] });
  }

  /* ======================= utilidades ======================= */
  function rgb(h) { h = String(h).replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function dist(a, b) { return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2)); }
  function titulo1(t) { return String(t || '').toLowerCase().replace(/(^|[\s-])\S/g, function (m) { return m.toUpperCase(); }).replace(/ (De|Do|Da|Dos|Das|E) /g, function (m) { return m.toLowerCase(); })
    .replace(/\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|B\d+[a-z]?)\b/g, function (m) { return m.toUpperCase(); }); }
  function norm(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim(); }
  function ddmm(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
  function br(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
  function periodo(de, ate) {   // igual ao periodoMapa do app.js
    if (!de || !ate) return 'data pendente';
    if (de === ate) return br(de);
    if (de.slice(0, 4) !== ate.slice(0, 4)) return br(de) + ' a ' + br(ate);
    return ddmm(de) + ' a ' + br(ate);
  }
  function validade(de, ate) { return de && ate ? 'VÁLIDO: 09h ' + ddmm(de) + ' às 09h ' + ddmm(somaDias(ate, 1)) + ', hora local' : ''; }
  function munSel() { if (!MUNS) return null; var n = norm(O('barr').mun); return MUNS.features.filter(function (f) { return norm(f.properties.nome) === n; })[0] || null; }
  function barragensSel() {
    if (!ANM) return [];
    var nv = O('barr').nv || [];
    return ANM.filter(function (b) { return b.uf === 'MG' && nv.indexOf(b.nivel) >= 0 && isFinite(b.lon) && isFinite(b.lat); });
  }
  function setStatus(t, tipo) { var el = $('mnStatus'); if (!el) return; el.innerHTML = t; el.className = 'status small' + (tipo ? ' mn-' + tipo : ''); }

  /* ===================== copiado de chuva/app-drive.js (bordas suaves) ===================== */
// v1.15: bordas suaves — curva que PASSA pelos pontos clicados (spline cardinal fechada, tensão baixa):
// arredonda de leve, sem cortar a área nem estufar o desenho. O desenho original continua guardado para edição.
function suavizarAnel(r,n){
  const P=r.slice(0,-1),N=P.length;if(N<3)return r;
  const seg=n||10,c=0.18,out=[];
  for(let i=0;i<N;i++){
    const p0=P[(i-1+N)%N],p1=P[i],p2=P[(i+1)%N],p3=P[(i+2)%N];
    const m1=[c*(p2[0]-p0[0]),c*(p2[1]-p0[1])],m2=[c*(p3[0]-p1[0]),c*(p3[1]-p1[1])];
    for(let s=0;s<seg;s++){const t=s/seg,t2=t*t,t3=t2*t,h00=2*t3-3*t2+1,h10=t3-2*t2+t,h01=-2*t3+3*t2,h11=t3-t2;
      out.push([h00*p1[0]+h10*m1[0]+h01*p2[0]+h11*m2[0],h00*p1[1]+h10*m1[1]+h01*p2[1]+h11*m2[1]]);}
  }
  out.push(out[0].slice());return out;
}
function suavizarFeature(f){
  try{const g=f&&f.geometry;if(!g)return f;
    const anel=r=>r.length>=4?suavizarAnel(r,10):r;
    if(g.type==='Polygon')return {...f,geometry:{type:'Polygon',coordinates:g.coordinates.map(anel)}};
    if(g.type==='MultiPolygon')return {...f,geometry:{type:'MultiPolygon',coordinates:g.coordinates.map(p=>p.map(anel))}};
  }catch(e){}
  return f;
}
  /* ===================== copiado de chuva/app-drive.js (editor de áreas) =====================
     Única mudança: o teclado só age quando o mapa de trabalho está visível (o editor fica numa aba que pode estar
     escondida — no modo Automático o Ctrl+Z não pode mexer nas áreas do Manual). */
function criarEditorAreas(o){
  const map=o.map,MAXH=40;
  const historico=[];
  let ed=null;                       // sessão de edição em andamento
  const copiar=v=>Array.isArray(v)?v.map(copiar):L.latLng(v.lat,v.lng);
  const transladar=(v,dLat,dLng)=>Array.isArray(v)?v.map(x=>transladar(x,dLat,dLng)):L.latLng(v.lat+dLat,v.lng+dLng);

  /* ---------- barras flutuantes no mapa ---------- */
  const css=document.createElement('style');
  css.textContent=`.ea-barra{position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:1000;display:none;
    align-items:center;gap:6px;flex-wrap:wrap;justify-content:center;max-width:calc(100% - 120px);
    background:#fff;border:1px solid #9fb6d6;border-radius:8px;padding:6px 8px;box-shadow:0 2px 10px rgba(0,0,0,.18);
    font:13px/1.2 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f2a4a}
  .ea-barra b{margin-right:2px}.ea-barra button,.ea-barra select{font:inherit;padding:4px 8px;border:1px solid #9fb6d6;
    border-radius:6px;background:#f4f8fd;color:#0f2a4a;cursor:pointer}
  .ea-barra button:hover{background:#e3edf9}.ea-barra button.ea-ok{background:#1f6fd1;border-color:#1f6fd1;color:#fff}
  .ea-barra button.ea-perigo{color:#b42318;border-color:#e4a5a0;background:#fff5f4}
  .ea-barra button.ea-ativo{background:#0f2a4a;color:#fff;border-color:#0f2a4a}
  .ea-desfazer{position:absolute;right:10px;bottom:28px;z-index:1000;font:13px system-ui,Arial,sans-serif;padding:5px 9px;
    border:1px solid #9fb6d6;border-radius:6px;background:#fff;color:#0f2a4a;cursor:pointer;box-shadow:0 1px 5px rgba(0,0,0,.15)}
  .ea-desfazer:disabled{opacity:.45;cursor:default}
  .ea-movendo,.ea-movendo .leaflet-interactive{cursor:move!important}`;
  document.head.appendChild(css);
  const cont=map.getContainer();
  const nova=html=>{const d=document.createElement('div');d.className='ea-barra';d.innerHTML=html;cont.appendChild(d);
    L.DomEvent.disableClickPropagation(d);L.DomEvent.disableScrollPropagation(d);return d;};
  const barraDesenho=nova('<b>Desenhando</b><button data-a="ponto" title="Ctrl+Z">↶ Desfazer ponto</button>'+
    '<button data-a="cancelar" class="ea-perigo" title="Esc">Cancelar desenho</button>'+
    '<span style="opacity:.75">Feche clicando no 1º ponto</span>');
  const barraEdicao=nova('<b>Editando área</b><select data-a="nivel" title="Nível / classificação"></select>'+
    '<button data-a="mover" title="Arrastar a área inteira">✥ Mover</button>'+
    '<button data-a="desfazer" title="Ctrl+Z">↶ Desfazer</button>'+
    '<button data-a="concluir" class="ea-ok" title="Enter">Concluir</button>'+
    '<button data-a="cancelar" title="Esc">Cancelar</button>'+
    '<button data-a="excluir" class="ea-perigo">Excluir área</button>');
  const btnDesfazer=document.createElement('button');
  btnDesfazer.title='Desfazer a última ação (Ctrl+Z)';btnDesfazer.type='button';btnDesfazer.disabled=true;
  // botão no cabeçalho do mapa (como na Previsão); sem cabeçalho, fica flutuando no canto do mapa
  const cabMapa=document.getElementById('hMap')&&document.getElementById('hMap').closest('header');
  if(cabMapa){btnDesfazer.className='btn small ea-desfazer-cab';btnDesfazer.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>Desfazer';cabMapa.appendChild(btnDesfazer);}
  else{btnDesfazer.className='ea-desfazer';btnDesfazer.textContent='↶ Desfazer';cont.appendChild(btnDesfazer);L.DomEvent.disableClickPropagation(btnDesfazer);}
  const q=(b,a)=>b.querySelector(`[data-a="${a}"]`);
  const sel=q(barraEdicao,'nivel');
  sel.innerHTML=o.niveis().map(n=>`<option value="${n.id}">${n.label}</option>`).join('');

  /* ---------- histórico geral (áreas criadas, editadas, excluídas) ---------- */
  function retrato(){
    const a=[];
    o.grupo.eachLayer(l=>{const f=JSON.parse(JSON.stringify(o.original(l)));f.properties={...(f.properties||{}),level:o.nivelDe(l)};a.push(f);});
    return a;
  }
  function empilhar(r){historico.push(r||retrato());if(historico.length>MAXH)historico.shift();btnDesfazer.disabled=false;}
  function desfazerGeral(){
    if(!historico.length){o.status('Nada para desfazer.');return;}
    const r=historico.pop();btnDesfazer.disabled=!historico.length;
    o.grupo.clearLayers();r.forEach(f=>o.adicionar(f,f.properties.level));
    o.aposMudanca();o.status('Última ação desfeita.');
  }
  function zerarHistorico(){historico.length=0;btnDesfazer.disabled=true;}

  /* ---------- edição de uma área ---------- */
  /* O Leaflet.draw guarda a referência dos vértices; depois de setLatLngs é preciso atualizá-la. */
  function ativarVertices(poly){
    try{poly.editing.disable();}catch(e){}
    poly.fire('revert-edited',{layer:poly});   // faz o Leaflet.draw reler os vértices atuais
    poly.editing.enable();
  }
  function estiloEdicao(nivel){return {...o.estilo(nivel),fillOpacity:.45,dashArray:'6 4',weight:2.5};}
  function iniciar(layer){
    if(ed||o.desenhoAtivo())return;
    const antes=retrato();
    const f=o.original(layer),g=f&&f.geometry;
    if(!g||(g.type!=='Polygon'&&g.type!=='MultiPolygon')){o.status('Esta área não pode ser editada.');return;}
    const latlngs=L.GeoJSON.coordsToLatLngs(g.coordinates,g.type==='Polygon'?1:2);
    const nivel=o.nivelDe(layer);
    const poly=L.polygon(latlngs,estiloEdicao(nivel)).addTo(map);
    o.grupo.removeLayer(layer);
    ed={layer,poly,nivel,nivelInicial:nivel,antes,pilha:[copiar(poly.getLatLngs())],modo:'vertices',arrasto:null};
    poly.on('edit',()=>{if(ed)ed.pilha.push(copiar(poly.getLatLngs()));});
    poly.on('mousedown',inicioArrasto);
    ativarVertices(poly);
    sel.value=nivel;mostrarModo();
    barraEdicao.style.display='flex';
    o.status('Editando: arraste os vértices, arraste o ponto do meio de um lado para criar vértice, clique num vértice para removê-lo. Concluir = Enter, Cancelar = Esc.');
  }
  function mostrarModo(){
    const b=q(barraEdicao,'mover');
    b.classList.toggle('ea-ativo',ed&&ed.modo==='mover');
    b.textContent=ed&&ed.modo==='mover'?'✎ Editar vértices':'✥ Mover';
    cont.classList.toggle('ea-movendo',!!ed&&ed.modo==='mover');
  }
  function alternarMover(){
    if(!ed)return;
    if(ed.modo==='vertices'){ed.modo='mover';ed.poly.editing.disable();o.status('Mover: clique e arraste a área. Clique em "Editar vértices" para voltar aos vértices.');}
    else{ed.modo='vertices';ativarVertices(ed.poly);o.status('Editando os vértices.');}
    mostrarModo();
  }
  function inicioArrasto(e){
    if(!ed||ed.modo!=='mover')return;
    L.DomEvent.stop(e);
    map.dragging.disable();
    ed.arrasto={ini:e.latlng,base:copiar(ed.poly.getLatLngs())};
    map.on('mousemove',arrastando);map.once('mouseup',fimArrasto);
    document.addEventListener('mouseup',fimArrasto,{once:true});
  }
  function arrastando(e){
    if(!ed||!ed.arrasto)return;
    const a=ed.arrasto;ed.poly.setLatLngs(transladar(a.base,e.latlng.lat-a.ini.lat,e.latlng.lng-a.ini.lng));
  }
  function fimArrasto(){
    map.off('mousemove',arrastando);map.dragging.enable();
    if(!ed||!ed.arrasto)return;
    ed.arrasto=null;ed.pilha.push(copiar(ed.poly.getLatLngs()));
  }
  function desfazerEdicao(){
    if(!ed)return;
    if(ed.pilha.length<2){o.status('Nada para desfazer nesta edição.');return;}
    ed.pilha.pop();
    const vertices=ed.modo==='vertices';
    if(vertices)ed.poly.editing.disable();
    ed.poly.setLatLngs(copiar(ed.pilha[ed.pilha.length-1]));
    if(vertices)ativarVertices(ed.poly);
    o.status('Alteração desfeita.');
  }
  function encerrar(){
    if(!ed)return;
    try{ed.poly.editing.disable();}catch(e){}
    map.off('mousemove',arrastando);map.dragging.enable();
    map.removeLayer(ed.poly);
    ed=null;barraEdicao.style.display='none';mostrarModo();
  }
  function cancelar(){
    if(!ed)return;
    const layer=ed.layer;encerrar();
    o.grupo.addLayer(layer);o.reordenar();
    o.status('Edição cancelada. A área ficou como estava.');
  }
  function concluir(){
    if(!ed)return;
    if(ed.pilha.length<2&&ed.nivel===ed.nivelInicial){cancelar();o.status('Nenhuma alteração.');return;}
    const f=ed.poly.toGeoJSON();f.properties={level:ed.nivel};
    try{
      if(window.turf&&turf.kinks&&turf.kinks(f).features.length){
        alert('A área ficou com lados se cruzando. Ajuste os vértices (ou use Desfazer) antes de concluir.');return;
      }
    }catch(e){}
    const antes=ed.antes;encerrar();
    empilhar(antes);
    const novas=o.adicionar(f,f.properties.level);
    o.aposMudanca();
    o.status(novas&&novas.length===0?'A área editada ficou fora de Minas Gerais e foi removida (use Desfazer para voltar).':'Área atualizada.');
  }
  function excluir(){
    if(!ed)return;
    const antes=ed.antes;encerrar();empilhar(antes);
    o.aposMudanca();o.status('Área excluída (use Desfazer para voltar).');
  }
  sel.onchange=()=>{if(!ed)return;ed.nivel=sel.value;ed.poly.setStyle(estiloEdicao(ed.nivel));};
  q(barraEdicao,'mover').onclick=alternarMover;
  q(barraEdicao,'desfazer').onclick=desfazerEdicao;
  q(barraEdicao,'concluir').onclick=concluir;
  q(barraEdicao,'cancelar').onclick=cancelar;
  q(barraEdicao,'excluir').onclick=()=>{if(confirm('Excluir esta área?'))excluir();};
  btnDesfazer.onclick=()=>{if(ed)desfazerEdicao();else desfazerGeral();};

  /* ---------- desenho novo ---------- */
  map.on(L.Draw.Event.DRAWSTART,()=>{if(ed)cancelar();barraDesenho.style.display='flex';});
  map.on(L.Draw.Event.DRAWSTOP,()=>{barraDesenho.style.display='none';});
  function desfazerPonto(){
    const dc=o.controleDesenho();
    if(dc&&dc.enabled()&&dc._markers&&dc._markers.length){dc.deleteLastVertex();o.status('Último ponto removido.');}
    else o.status('Nenhum ponto para desfazer.');
  }
  q(barraDesenho,'ponto').onclick=desfazerPonto;
  q(barraDesenho,'cancelar').onclick=()=>{const dc=o.controleDesenho();if(dc)dc.disable();o.status('Desenho cancelado.');};

  /* ---------- teclado ---------- */
  document.addEventListener('keydown',e=>{
    if(!cont.getClientRects().length)return;          // (manual v4) mapa de trabalho escondido: não age
    const t=e.target,campo=t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&(e.key==='z'||e.key==='Z')){
      if(campo&&!ed)return;                         // Ctrl+Z normal dentro dos campos de texto
      e.preventDefault();
      if(o.desenhoAtivo())desfazerPonto(); else if(ed)desfazerEdicao(); else desfazerGeral();
      return;
    }
    if(!ed||campo)return;
    if(e.key==='Escape'){e.preventDefault();cancelar();}
    else if(e.key==='Enter'){e.preventDefault();concluir();}
  });

  return {
    /* chamar para cada camada criada: clique entra em edição */
    ligar(layer){
      layer.on('click',e=>{if(ed||o.desenhoAtivo())return;L.DomEvent.stop(e);iniciar(layer);});
      if(layer.bindTooltip&&!layer.getTooltip())layer.bindTooltip('Clique para editar',{sticky:true,opacity:.85});
    },
    /* percorre as áreas, incluindo a que está em edição (com a forma de antes da edição):
       assim "Salvar", PNG, KML e cálculos não perdem a área no meio de uma edição */
    cadaCamada(fn){o.grupo.eachLayer(fn);if(ed)fn(ed.layer);},
    empilhar,zerarHistorico,cancelar,
    emEdicao:()=>!!ed
  };
}
  /* ======================= fim do código copiado ======================= */

  /* ======================= editor (um só, mostra o mapa escolhido) ======================= */
  var map = null, drawnItems = null, editorAreas = null, drawControl = null, MG_MASK = null, pontosLayer = null, munLayer = null, imgLayer = null, legCtl = null;
  var SUB = 'reserv', ATUAL = 'reserv', selecionado = null, libs = null, pronto = false;
  var IMG = {};          // imagem importada por mapa (só nesta sessão): {url, bounds, nome}
  var CACHE = {};        // áreas recortadas em Minas, por mapa (para os mapas que não estão no editor)

  function clipFeature(f) {
    try {
      var sf = f.properties && f.properties.importada ? f : suavizarFeature(f), mask = MG_MASK;
      try { var b = turf.bbox(sf), m = 0.05, bc = turf.bboxClip(MG_MASK, [b[0] - m, b[1] - m, b[2] + m, b[3] + m]); if (bc && bc.geometry && bc.geometry.coordinates && bc.geometry.coordinates.length) mask = bc; } catch (e) { }
      return turf.intersect(turf.featureCollection([sf, mask]));
    } catch (e) { console.warn('recorte', e); return null; }
  }
  function addFeature(f, id) {
    var lv = nivel(id); if (!lv) return [];
    var cl = clipFeature(f); if (!cl) return [];
    var added = [], orig = JSON.parse(JSON.stringify(f));
    orig.properties = Object.assign({}, orig.properties || {}, { level: id });
    L.geoJSON(cl, { style: styleFor(lv), onEachFeature: function (ff, l) { l._level = id; l._orig = orig; drawnItems.addLayer(l); editorAreas.ligar(l); added.push(l); } });
    refreshZ(); return added;
  }
  function refreshZ() { niveisDe(M(ATUAL).escala).forEach(function (lv) { drawnItems.eachLayer(function (l) { if (l._level === lv.id && l.bringToFront) l.bringToFront(); }); }); }
  function features() { var a = []; if (!editorAreas) return a; editorAreas.cadaCamada(function (l) { var f = l._orig ? JSON.parse(JSON.stringify(l._orig)) : l.toGeoJSON(); f.properties = Object.assign({}, f.properties || {}, { level: l._level }); a.push(f); }); return a; }
  function recortadasEditor() { var a = []; drawnItems.eachLayer(function (l) { var lv = nivel(l._level); if (lv) a.push({ rank: lv.rank, geom: l.toGeoJSON().geometry }); }); return a; }
  // áreas recortadas de qualquer mapa (o do editor vem das camadas; os outros, do que está guardado)
  function recortadas(id) {
    if (id === ATUAL && drawnItems) return recortadasEditor();
    var m = M(id), chave = JSON.stringify(m.areas).length + ':' + m.areas.length + ':' + m.escala;
    if (CACHE[id] && CACHE[id].chave === chave) return CACHE[id].lista;
    var lista = [];
    m.areas.forEach(function (f) { var lv = nivel(f.properties && f.properties.level); if (!lv) return; var cl = clipFeature(f); if (cl && cl.geometry) lista.push({ rank: lv.rank, geom: cl.geometry }); });
    CACHE[id] = { chave: chave, lista: lista };
    return lista;
  }
  function aposMudanca() { refreshZ(); M(ATUAL).areas = features(); gravar(); chips(); agendar(); }

  /* a faixa maior prevalece: cada área perde o que estiver coberto por faixa maior (sem misturar as transparências) */
  function visiveis(lista) {
    var T = turf, as = lista.slice().sort(function (a, b) { return b.rank - a.rank; }), out = [], acima = null;
    as.forEach(function (a) {
      var g = T.feature(a.geom);
      try { if (acima) g = T.difference(T.featureCollection([g, acima])); } catch (e) { }
      if (g && g.geometry) out.push({ rank: a.rank, geometry: g.geometry });
      try { acima = acima ? T.union(T.featureCollection([acima, T.feature(a.geom)])) : T.feature(a.geom); } catch (e) { }
    });
    return out.sort(function (a, b) { return a.rank - b.rank; });
  }
  function comCaixa(lista) { lista.forEach(function (a) { if (!a.bb) try { a.bb = turf.bbox(a.geom); } catch (e) { a.bb = [-180, -90, 180, 90]; } }); return lista; }
  function rankEm(lista, lon, lat) {
    var melhor = -1, pt = null;
    for (var i = 0; i < lista.length; i++) {
      var a = lista[i]; if (a.rank <= melhor) continue;
      if (lon < a.bb[0] || lon > a.bb[2] || lat < a.bb[1] || lat > a.bb[3]) continue;
      pt = pt || turf.point([lon, lat]);
      if (turf.booleanPointInPolygon(pt, a.geom)) melhor = a.rank;
    }
    return melhor;
  }
  // faixa num ponto: a maior área sobre ele; fora do contorno de Minas (reservatório na divisa, no rio), a maior faixa a até 20 km
  function faixaPonto(lista, lon, lat) {
    comCaixa(lista);
    var r = rankEm(lista, lon, lat);
    if (r >= 0 || turf.booleanPointInPolygon(turf.point([lon, lat]), MG_MASK)) return { rank: r, perto: false };
    var circ = turf.circle(turf.point([lon, lat]), 20, { units: 'kilometers', steps: 24 }), p = -1;
    lista.forEach(function (a) { if (a.rank > p) try { if (turf.booleanIntersects(circ, a.geom)) p = a.rank; } catch (e) { } });
    return { rank: p, perto: p >= 0 };
  }
  // mesorregiões: os mesmos pontos de amostragem para todos os mapas (grade de 0,1°)
  var AMOSTRA = null;
  function amostra() {
    if (AMOSTRA) return AMOSTRA;
    AMOSTRA = API.MESO.features.map(function (f) {
      var g = turf.feature(f.geometry), b = turf.bbox(g), pts = [];
      for (var lat = b[1] + 0.05; lat < b[3]; lat += 0.1) for (var lon = b[0] + 0.05; lon < b[2]; lon += 0.1) if (turf.booleanPointInPolygon(turf.point([lon, lat]), g)) pts.push([lon, lat]);
      return { nome: f.properties && (f.properties.name || f.properties.NOME) || 'Mesorregião', pts: pts };
    });
    return AMOSTRA;
  }
  function mesoStats(id) {
    var lista = comCaixa(recortadas(id).slice());
    return amostra().map(function (m) {
      var c = {}, maior = -1;
      m.pts.forEach(function (p) { var r = rankEm(lista, p[0], p[1]); c[r] = (c[r] || 0) + 1; if (r > maior) maior = r; });
      var pred = -1, pc = -1; Object.keys(c).forEach(function (k) { if (c[k] > pc || (c[k] === pc && +k > pred)) { pc = c[k]; pred = +k; } });
      return { nome: m.nome, pred: pred, maior: maior, pct: m.pts.length ? Math.round(100 * pc / m.pts.length) : 0 };
    });
  }
  function nomeRank(id, r) { var e = M(id).escala, ls = niveisDe(e); return r >= 0 && ls[r] ? ls[r].label : baseDe(e).label; }
  function corRank(id, r) { var e = M(id).escala, ls = niveisDe(e); return r >= 0 && ls[r] ? ls[r] : { fill: baseDe(e).fill, opacity: 1 }; }

  /* ======================= mapa final ======================= */
  function opMapa(id) {
    var m = M(id), sub = subDe(id), o = O(sub), e = m.escala, vs = visiveis(recortadas(id)), usados = {};
    vs.forEach(function (v) { usados[v.rank] = 1; });
    var leg;
    if (e === 'mm') leg = MM.map(function (l) { return { fill: l.fill, label: l.label }; });   // como nos mapas automáticos: a legenda inteira
    else { leg = TEND.filter(function (l) { return usados[l.rank]; }).slice().reverse().map(function (l) { return { fill: l.fill, opacity: l.opacity, label: l.label }; }); leg.push({ fill: BASE_TEND.fill, label: BASE_TEND.label }); }
    var pontos = [], lagos = [], titulo = 'Total Previsto de Precipitação';
    if (sub === 'reserv' && o.pontos) pontos = API.RESERVOIRS.map(function (r) { return { rotulo: r[1], lon: r[2], lat: r[3], lado: API.LADO_RES[r[1]] }; });
    if (sub === 'barr') {
      if (o.prod === 'municipio') {
        var mm = munSel(); if (mm) { lagos = [{ geometry: mm.geometry }]; leg.push({ fill: '#fff', stroke: '#c0392b', forma: 'contorno', label: titulo1(mm.properties.nome) }); titulo += ' · ' + titulo1(mm.properties.nome); }
      } else {
        var usN = {};
        pontos = barragensSel().map(function (b) { usN[b.nivel] = 1; return { rotulo: o.pontos ? titulo1(b.nome.replace(/^barragem\s+/i, '')) : '', lon: b.lon, lat: b.lat, forma: 'losango', cor: COR_NIVEL[b.nivel], contorno: '#1a1a1a' }; });
        [3, 2, 1].forEach(function (n) { if (usN[n]) leg.push({ fill: COR_NIVEL[n], stroke: '#1a1a1a', forma: 'losango', label: 'Barragem nível ' + n }); });
        titulo += ' · Barragens';
      }
    }
    var base = baseDe(e);
    return {
      titulo: (m.titulo || '').trim() || titulo + ' - ' + periodo(m.de, m.ate),
      validade: null, textoValidade: validade(m.de, m.ate),
      credito: 'Fonte de dados: ' + ((o.fonte || '').trim() || 'Análise do meteorologista') + ' - SIMGE/IGAM, ' + (m.ate || hoje()).slice(0, 4),
      fundo: '',
      areas: [{ geometry: MG_MASK.geometry, fill: base.fill, strokeWidth: 0 }].concat(vs.map(function (v) {
        var l = niveisDe(e)[v.rank]; return { geometry: v.geometry, fill: l.fill, opacity: l.opacity, stroke: e === 'mm' ? l.fill : l.stroke, strokeWidth: e === 'mm' ? 0.05 : 0.15 }; })),
      legenda: leg,
      cidades: o.cidades ? API.cidadesPadrao().map(function (c) { return { nome: c[0], lon: c[1], lat: c[2], posicao: pontos.length && sub === 'reserv' ? API.POS_CIDADE_RES[c[0]] : undefined }; }) : [],
      pontos: pontos, lagos: lagos
    };
  }
  function subDe(id) { var r = 'reserv'; Object.keys(SUBS).forEach(function (k) { SUBS[k].mapas.forEach(function (m) { if (m.id === id) r = k; }); }); return r; }

  /* ======================= tabelas ======================= */
  function linhasPontos(id) {
    var sub = subDe(id), o = O(sub), lista = recortadas(id).slice();
    if (sub === 'barr' && o.prod === 'municipio') {
      var m = munSel(); if (!m) return [];
      var T = turf, mg = T.feature(m.geometry), aTot = T.area(mg), por = {}, maior = -1;
      visiveis(lista).forEach(function (v) {
        try { var x = T.intersect(T.featureCollection([mg, T.feature(v.geometry)])); if (x) { por[v.rank] = (por[v.rank] || 0) + T.area(x); if (v.rank > maior) maior = v.rank; } } catch (e) { }
      });
      var soma = 0; Object.keys(por).forEach(function (k) { soma += por[k]; });
      var pred = -1, pa = Math.max(0, aTot - soma); Object.keys(por).forEach(function (k) { if (por[k] > pa) { pa = por[k]; pred = +k; } });
      return [{ nome: titulo1(m.properties.nome), maior: maior, pred: pred, pct: aTot ? Math.round(100 * pa / aTot) : 0 }];
    }
    var pts = sub === 'barr'
      ? barragensSel().map(function (b) { return { nome: b.nome, sig: titulo1(b.municipio), nv: 'N' + b.nivel, lon: b.lon, lat: b.lat }; })
      : API.RESERVOIRS.map(function (r) { return { nome: r[0], sig: r[1], lon: r[2], lat: r[3] }; });
    return pts.map(function (p) { var f = faixaPonto(lista, p.lon, p.lat); p.rank = f.rank; p.perto = f.perto; return p; });
  }
  function amostraCor(id, r) { var c = corRank(id, r); return '<span class="mnSw" style="background:' + c.fill + (c.opacity < 1 ? ';opacity:' + (0.4 + c.opacity * 0.6) : '') + '"></span>'; }
  function celula(id, r) { return amostraCor(id, r) + esc(nomeRank(id, r)); }
  function tabela() {
    var S = SUBS[SUB], cab = [], linhas = [], nota = '', resumo = '';
    if (S.tabela === 'meso') {
      var stats = S.mapas.map(function (c) { return mesoStats(c.id); });
      cab = ['Mesorregião'];
      S.mapas.forEach(function (c) { cab.push(c.rotulo + ' · predominante', c.rotulo + ' · maior faixa'); });
      stats[0].forEach(function (s, i) {
        var tr = ['<strong>' + esc(s.nome) + '</strong>'];
        S.mapas.forEach(function (c, k) { var x = stats[k][i]; tr.push(celula(c.id, x.pred) + ' <span class="small">(' + x.pct + '%)</span>', celula(c.id, x.maior)); });
        linhas.push(tr);
      });
      resumo = S.mapas.map(function (c, k) {
        var st = stats[k], top = st.reduce(function (a, s) { return Math.max(a, s.pred); }, -1);
        var nomes = st.filter(function (s) { return s.pred === top; }).map(function (s) { return s.nome; });
        return '<b>' + esc(c.rotulo) + ':</b> ' + (top < 0 ? 'sem áreas desenhadas' : esc(nomes.slice(0, 5).join(', ')) + ' (' + esc(nomeRank(c.id, top)) + ' predominante)');
      }).join('<br>');
      nota = 'Faixa predominante = a que cobre a maior parte da mesorregião (amostragem a cada 0,1°); maior faixa = a maior que toca a mesorregião.';
    } else {
      var id = S.mapas[0].id, ls = linhasPontos(id), o = O(SUB);
      if (SUB === 'barr' && o.prod === 'municipio') {
        cab = ['Município', 'Maior faixa no município', 'Faixa predominante (área)'];
        linhas = ls.map(function (l) { return [esc(l.nome), celula(id, l.maior), celula(id, l.pred) + ' <span class="small">(' + l.pct + '% da área)</span>']; });
        if (!ls.length) linhas = [['<span class="small">Digite o nome de um município de Minas Gerais.</span>', '', '']];
        nota = 'Maior faixa que toca o município e a faixa que cobre a maior parte dele.';
      } else {
        var dv = function (l) { return l.perto ? ' <span class="small" title="Fora do contorno de Minas (na divisa): a maior faixa a até 20 km">· divisa</span>' : ''; };
        if (SUB === 'barr') { cab = ['Barragem', 'Município', 'Nível', 'Faixa']; linhas = ls.map(function (l) { return [esc(l.nome), esc(l.sig), '<strong>' + esc(l.nv) + '</strong>', celula(id, l.rank) + dv(l)]; }); if (!ls.length) linhas = [['<span class="small">' + (ANM ? 'Nenhuma barragem nos níveis marcados.' : 'Lista da ANM indisponível.') + '</span>', '', '', '']]; }
        else { cab = ['Reservatório', 'Sigla', 'Faixa']; linhas = ls.map(function (l) { return [esc(l.nome), '<strong>' + esc(l.sig) + '</strong>', celula(id, l.rank) + dv(l)]; }); }
        nota = 'Faixa da maior área sobre o ponto. Na divisa (fora do contorno de Minas), a maior faixa a até 20 km.';
      }
    }
    $('mnCab').innerHTML = '<tr>' + cab.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr>';
    $('mnTabela').innerHTML = linhas.map(function (tr) { return '<tr>' + tr.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('');
    $('mnTabNota').textContent = nota;
    $('mnTabResumo').innerHTML = resumo; $('mnTabResumo').hidden = !resumo;
  }

  /* ======================= gerar (prévias e tabela) ======================= */
  var tGer = null;
  function agendar() { clearTimeout(tGer); tGer = setTimeout(gerar, 350); }
  function temAreas(id) { return id === ATUAL && drawnItems ? drawnItems.getLayers().length > 0 : M(id).areas.length > 0; }
  function gerar() {
    if (!pronto || !visivelManual()) return;
    var S = SUBS[SUB];
    try {
      S.mapas.forEach(function (c) {
        var cx = $('mnPrev_' + c.id); if (!cx) return;
        var op = opMapa(c.id), img = new Image();
        if (c.id === ATUAL) $('mnTitulo').placeholder = op.titulo;
        img.alt = op.titulo; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LayoutMapa.svg(op));
        cx.innerHTML = ''; cx.appendChild(img);
        var n = M(c.id).areas.length, b = $('mnPng_' + c.id);
        if (b) b.disabled = !temAreas(c.id);
        var inf = $('mnPrevInf_' + c.id); if (inf) inf.textContent = periodo(M(c.id).de, M(c.id).ate) + ' · ' + (M(c.id).escala === 'mm' ? '12 faixas (mm)' : '5 faixas') + ' · ' + (n ? n + (n > 1 ? ' áreas' : ' área') : 'sem áreas');
      });
      tabela();
      var bc = $('mnCsv_' + SUB); if (bc) bc.disabled = !S.mapas.some(function (c) { return temAreas(c.id); });
    } catch (e) { console.error(e); setStatus('Não foi possível montar o mapa final: ' + esc(e.message), 'erro'); }
  }

  /* ======================= PNG e CSV ======================= */
  function baixar(nome, blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
  function nomeArq(id, ext) {
    var c = mapaCfg(id), m = M(id), o = O(subDe(id)), mun = subDe(id) === 'barr' && o.prod === 'municipio' && munSel();
    var base = mun ? titulo1(mun.properties.nome).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_') : c.arq;
    return 'Manual_' + base + '_' + (m.de || '').replace(/-/g, '') + '_a_' + (m.ate || '').replace(/-/g, '') + '.' + ext;
  }
  function png(id, b) {
    var t = b.textContent; b.disabled = true; b.textContent = 'Gerando…';
    LayoutMapa.png(opMapa(id)).then(function (blob) { baixar(nomeArq(id, 'png'), blob); })
      .catch(function (e) { setStatus('Não foi possível gerar o PNG: ' + esc(e.message), 'erro'); })
      .then(function () { b.disabled = false; b.textContent = t; });
  }
  function csv() {
    var q = function (v) { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var S = SUBS[SUB], ls = [], id0 = S.mapas[0].id, o = O(SUB);
    if (S.tabela === 'meso') {
      var stats = S.mapas.map(function (c) { return mesoStats(c.id); }), cab = ['Mesorregião'];
      S.mapas.forEach(function (c) { cab.push(c.rotulo + ' - predominante', c.rotulo + ' - % da área', c.rotulo + ' - maior faixa'); });
      ls.push(cab);
      stats[0].forEach(function (s, i) { var tr = [s.nome]; S.mapas.forEach(function (c, k) { var x = stats[k][i]; tr.push(nomeRank(c.id, x.pred), x.pct, nomeRank(c.id, x.maior)); }); ls.push(tr); });
    } else if (SUB === 'barr' && o.prod === 'municipio') {
      ls.push(['Município', 'Maior faixa no município', 'Faixa predominante (área)', '% da área']);
      linhasPontos(id0).forEach(function (l) { ls.push([l.nome, nomeRank(id0, l.maior), nomeRank(id0, l.pred), l.pct]); });
    } else {
      ls.push((SUB === 'barr' ? ['Barragem', 'Município', 'Nível'] : ['Reservatório', 'Sigla']).concat(['Faixa de chuva prevista', 'Observação', 'Longitude', 'Latitude']));
      linhasPontos(id0).forEach(function (l) { ls.push((SUB === 'barr' ? [l.nome, l.sig, l.nv] : [l.nome, l.sig]).concat([nomeRank(id0, l.rank), l.perto ? 'na divisa: maior faixa a até 20 km' : '', l.lon.toFixed(5).replace('.', ','), l.lat.toFixed(5).replace('.', ',')])); });
    }
    ls.push([]);
    S.mapas.forEach(function (c) { var m = M(c.id); ls.push(['# ' + c.rotulo + ': ' + periodo(m.de, m.ate) + ' · ' + validade(m.de, m.ate) + ' · escala ' + (m.escala === 'mm' ? '12 faixas (mm)' : '5 faixas da Tendência')]); });
    ls.push(['# Fonte: ' + ((o.fonte || '').trim() || 'Análise do meteorologista') + ' · mapa manual (desenho do meteorologista; ferramenta em teste)']);
    var m0 = M(id0), nome = 'Manual_Tabela_' + SUBS[SUB].arq + '_' + (m0.de || '').replace(/-/g, '') + '_a_' + (M(S.mapas[S.mapas.length - 1].id).ate || '').replace(/-/g, '') + '.csv';
    baixar(nome, new Blob(['﻿' + ls.map(function (l) { return l.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  }

  /* ======================= importar o PNG da Chuva/Tendência ======================= */
  // Layout padrão (assets/layout-mapa.js): a posição de cada lon/lat na folha é conhecida. Cada pixel de Minas é comparado
  // com as 5 faixas (cor × opacidade) sobre os fundos possíveis (Minas sem mapa base e cores do OpenStreetMap); textos,
  // linhas e contornos brancos recebem a faixa dos vizinhos; manchas pequenas são ruído. Depois, cada faixa vira área.
  var FOLHA = { w: 297, h: 210 }, MAPX = 6.86137, MAPY = 19.8108, PPM = 8, TOL = 34;
  var FUNDOS = ['#ecf4f5', '#ffffff', '#f2efe9', '#f8f8f8', '#e0dfdf', '#d9d0c9', '#eef0d5', '#cdebb0', '#add19e', '#aed1a0', '#c8d7ab',
    '#def6c0', '#c8facc', '#aad3df', '#f7fabf', '#fcd6a4', '#f9b29c', '#e892a2', '#dddde8', '#ffffe5', '#f5dcba', '#ebdbe8', '#d6d99f', '#b5d0d0'];
  var ESPERADAS = (function () {
    var out = [];
    // branco puro NÃO é "sem previsão": é o contorno dos nomes e o ponto das cidades, por cima das áreas
    FUNDOS.forEach(function (f) { if (f !== '#ffffff') out.push({ c: rgb(f), lab: 0 }); });
    out.push({ c: [255, 255, 255], lab: -1 });
    TEND.forEach(function (l, i) {
      var F = rgb(l.fill), a = l.opacity;
      FUNDOS.forEach(function (f) { var B = rgb(f); out.push({ c: [0, 1, 2].map(function (k) { return a * F[k] + (1 - a) * B[k]; }), lab: i + 1 }); });
      out.push({ c: rgb(l.stroke), lab: i + 1 });
    });
    return out;
  })();
  var TEXTOS = ['#092b6a', '#1f2328', '#000000', '#2f3640', '#4d4d4d'].map(rgb);
  function ehTexto(r, g, b) {   // parte escura da reta "cor do texto → branco": nenhuma faixa fica a menos de ~48
    for (var i = 0; i < TEXTOS.length; i++) {
      var a = TEXTOS[i], ux = 255 - a[0], uy = 255 - a[1], uz = 255 - a[2], px = r - a[0], py = g - a[1], pz = b - a[2];
      var t = (px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz); if (t < 0) t = 0; if (t > 0.6) continue;
      var dx = px - t * ux, dy = py - t * uy, dz = pz - t * uz;
      if (dx * dx + dy * dy + dz * dz < 900) return true;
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
  function afastar(lab, W, H, r) {
    var a = new Uint8Array(W * H), b = new Uint8Array(W * H), x, y, k, i;
    for (i = 0; i < W * H; i++) a[i] = lab[i] === -1 ? 1 : 0;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { if (!a[y * W + x]) continue; for (k = -r; k <= r; k++) if (x + k >= 0 && x + k < W) b[y * W + x + k] = 1; }
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { if (!b[y * W + x]) continue; for (k = -r; k <= r; k++) if (y + k >= 0 && y + k < H) a[(y + k) * W + x] = 1; }
    for (i = 0; i < W * H; i++) if (a[i] && lab[i] >= 0) lab[i] = -1;
  }
  function preencher(lab, W, H, alvo) {   // pixels "alvo" (padrão -1) recebem o valor do vizinho mais próximo
    alvo = alvo === undefined ? -1 : alvo;
    var fila = new Int32Array(W * H), ini = 0, fim = 0, i;
    for (i = 0; i < W * H; i++) if (lab[i] >= 0) fila[fim++] = i;
    while (ini < fim) {
      var p = fila[ini++], x = p % W, y = (p / W) | 0, v = lab[p];
      if (x > 0 && lab[p - 1] === alvo) { lab[p - 1] = v; fila[fim++] = p - 1; }
      if (x < W - 1 && lab[p + 1] === alvo) { lab[p + 1] = v; fila[fim++] = p + 1; }
      if (y > 0 && lab[p - W] === alvo) { lab[p - W] = v; fila[fim++] = p - W; }
      if (y < H - 1 && lab[p + W] === alvo) { lab[p + W] = v; fila[fim++] = p + W; }
    }
    if (alvo === -1) for (i = 0; i < W * H; i++) if (lab[i] === -1) lab[i] = 0;
  }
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
  function abrirImagem(file) {
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { ok({ im: im, url: u }); };
      im.onerror = function () { URL.revokeObjectURL(u); no(new Error('o navegador não conseguiu abrir a imagem')); };
      im.src = u;
    });
  }
  function lerImagem(file) {
    if (!/^image\/(png|jpeg)$/.test(file.type) && !/\.(png|jpe?g)$/i.test(file.name)) return Promise.reject(new Error('use o PNG (ou JPG) do mapa gerado na ferramenta Chuva'));
    if (file.size > 30 * 1024 * 1024) return Promise.reject(new Error('arquivo grande demais (máx. 30 MB)'));
    return abrirImagem(file).then(function (o) {
      var im = o.im, w = im.naturalWidth, h = im.naturalHeight, prop = (w / h) / (FOLHA.w / FOLHA.h);
      var falha = function (t) { URL.revokeObjectURL(o.url); throw new Error(t); };
      if (Math.abs(prop - 1) > 0.012) falha('a imagem tem ' + w + ' × ' + h + ' px; o mapa da Chuva/Tendência é uma folha A4 deitada (3508 × 2480 px). Use o PNG baixado da ferramenta Chuva, sem cortar');
      if (w < 1200) falha('imagem pequena demais (' + w + ' px de largura). Use o PNG original (3508 px)');
      var s = w / FOLHA.w;
      var cv0 = document.createElement('canvas'); cv0.width = w; cv0.height = h;
      var c0 = cv0.getContext('2d', { willReadFrequently: true }); c0.drawImage(im, 0, 0);
      if (dist(px(c0, 273.2, 7.0, s), [0, 108, 191]) > 70 || dist(px(c0, 2.2, 100, s), [247, 252, 255]) > 40)
        falha('a imagem não está no layout padrão dos mapas (cabeçalho azul e folha clara). Use o PNG do mapa da ferramenta Chuva');
      cv0.width = cv0.height = 1;
      var MAPA = LayoutMapa.MAPA, W = Math.round(MAPA.wTotal * PPM), H = Math.round(MAPA.h * PPM);
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var cx = cv.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high';
      cx.drawImage(im, MAPX * s, MAPY * s, MAPA.wTotal * s, MAPA.h * s, 0, 0, W, H);
      var dados = cx.getImageData(0, 0, W, H).data;
      // imagem de conferência (por baixo do mapa de trabalho): o layout é lon/lat linear e o Leaflet é Mercator,
      // então cada linha é reposicionada pela latitude (senão a imagem ficaria deslocada até ~0,2° no meio de Minas)
      var Kg = MAPA.wTotal / (MAPA.xmax - MAPA.xmin), latN = MAPA.ymax, latS = MAPA.ymax - MAPA.h / Kg, lonL = MAPA.xmin + MAPA.wTotal / Kg;
      var merc = function (lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)); };
      // só Minas (o resto da folha — legenda, estados vizinhos — não entra por baixo do mapa de trabalho)
      var cmk = document.createElement('canvas'); cmk.width = W; cmk.height = H;
      var mk = cmk.getContext('2d'); mk.scale(PPM, PPM); mk.fillStyle = '#000'; mk.fill(new Path2D(GEO.mg), 'evenodd');
      var cf = document.createElement('canvas'); cf.width = Math.round(MAPA.wTotal * 4); cf.height = Math.round(MAPA.h * 4);
      var mf = document.createElement('canvas'); mf.width = cf.width; mf.height = cf.height;
      var cfx = cf.getContext('2d'), mfx = mf.getContext('2d'), yN = merc(latN), yS = merc(latS);
      for (var row = 0; row < cf.height; row++) {
        var my = yN - (row + 0.5) / cf.height * (yN - yS), lat = (2 * Math.atan(Math.exp(my)) - Math.PI / 2) * 180 / Math.PI;
        var sy = Math.max(0, Math.min(H - 1, (latN - lat) / (latN - latS) * H));
        cfx.drawImage(cv, 0, sy, W, 1, 0, row, cf.width, 1);
        mfx.drawImage(cmk, 0, sy, W, 1, 0, row, cf.width, 1);
      }
      cfx.globalCompositeOperation = 'destination-in'; cfx.drawImage(mf, 0, 0);
      var fundoUrl = cf.toDataURL('image/png'), limites = [[latS, MAPA.xmin], [latN, lonL]];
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
      URL.revokeObjectURL(o.url);
      if (!nMG) throw new Error('não foi possível localizar Minas Gerais no mapa');
      var cont = [0, 0, 0, 0, 0, 0];
      for (i = 0; i < n; i++) if (lab[i] >= 0) cont[lab[i]]++;
      for (var k = 1; k <= 5; k++) if (cont[k] < nMG * 0.002) for (i = 0; i < n; i++) if (lab[i] === k) { lab[i] = -1; nInc++; }
      afastar(lab, W, H, 2);
      preencher(lab, W, H);
      maioria(lab, W, H, 2);
      if (pequenas(lab, W, H, 12 * PPM * PPM)) preencher(lab, W, H);
      var area = [0, 0, 0, 0, 0, 0];
      for (i = 0; i < n; i++) if (lab[i] >= 0) area[lab[i]]++;
      return { W: W, H: H, lab: lab, area: area.map(function (a) { return a / nMG; }), incerto: nInc / nMG, nome: file.name, fundo: fundoUrl, limites: limites };
    });
  }
  // faixas lidas → áreas aninhadas: para cada faixa k, o contorno de "faixa ≥ k" (a maior fica por cima, como se desenha)
  function vetorizar(G) {
    var F = 4, w = Math.ceil(G.W / F), h = Math.ceil(G.H / F), lab = new Int8Array(w * h), x, y, i, k;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {   // moda de cada bloco 4 × 4 (2 células por mm)
      var c = [0, 0, 0, 0, 0, 0], tem = false;
      for (var dy = 0; dy < F; dy++) for (var dx = 0; dx < F; dx++) { var xx = x * F + dx, yy = y * F + dy; if (xx >= G.W || yy >= G.H) continue; var v = G.lab[yy * G.W + xx]; if (v >= 0) { c[v]++; tem = true; } }
      if (!tem) { lab[y * w + x] = -2; continue; }
      var b = 0; for (k = 1; k < 6; k++) if (c[k] > c[b]) b = k; lab[y * w + x] = b;
    }
    // fora de Minas, perto da divisa: a faixa de dentro continua um pouco (3 mm), para o contorno não seguir a divisa
    // (o recorte em Minas é feito depois, como em qualquer área desenhada)
    var d = new Int16Array(w * h).fill(-1), fila = new Int32Array(w * h), ini = 0, fim = 0;
    for (i = 0; i < w * h; i++) if (lab[i] >= 0) { d[i] = 0; fila[fim++] = i; }
    while (ini < fim) {
      var p = fila[ini++], px_ = p % w, py_ = (p / w) | 0;
      [[px_ - 1, py_], [px_ + 1, py_], [px_, py_ - 1], [px_, py_ + 1]].forEach(function (q) {
        if (q[0] < 0 || q[1] < 0 || q[0] >= w || q[1] >= h) return;
        var j = q[1] * w + q[0]; if (d[j] >= 0 || d[p] >= 6) return;
        d[j] = d[p] + 1; lab[j] = lab[p]; fila[fim++] = j;
      });
    }
    var MAPA = LayoutMapa.MAPA, K = MAPA.wTotal / (MAPA.xmax - MAPA.xmin), CPM = PPM / F;   // células por mm
    var feats = [];
    for (k = 1; k <= 5; k++) {
      var campo = new Float32Array(w * h), algum = false;
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {   // máscara "faixa ≥ k" suavizada (média 3 × 3)
        var s = 0, nn = 0;
        for (var ey = -1; ey <= 1; ey++) for (var ex = -1; ex <= 1; ex++) { var X = x + ex, Y = y + ey; if (X < 0 || Y < 0 || X >= w || Y >= h) { nn++; continue; } s += lab[Y * w + X] >= k ? 1 : 0; nn++; }
        campo[y * w + x] = s / nn; if (s) algum = true;
      }
      if (!algum) continue;
      var aneis = contornos(campo, w, h, 0.5).filter(function (r) { return Math.abs(areaAnel(r)) >= 12 * CPM * CPM; });
      montarPoligonos(aneis).forEach(function (pol) {
        var coords = pol.map(function (r) { return r.map(function (pt) { var xm = (pt[0] + 0.5) / CPM, ym = (pt[1] + 0.5) / CPM; return [+(MAPA.xmin + xm / K).toFixed(5), +(MAPA.ymax - ym / K).toFixed(5)]; }); });
        var f = { type: 'Feature', properties: { level: TEND[k - 1].id, importada: true }, geometry: { type: 'Polygon', coordinates: coords } };
        try { f = turf.simplify(f, { tolerance: 0.012, highQuality: true }); f = turf.cleanCoords(f); } catch (e) { }
        f.geometry.coordinates = f.geometry.coordinates.filter(function (r) { return r.length >= 4; });
        if (f.geometry.coordinates.length && f.geometry.coordinates[0].length >= 4) { f.properties = { level: TEND[k - 1].id, importada: true }; feats.push(f); }
      });
    }
    return feats;
  }
  function areaAnel(r) { var a = 0; for (var i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; }
  function dentroAnel(pt, r) { var c = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; }
  // marching squares no campo (borda com zeros, então todo contorno fecha); devolve anéis fechados em coordenadas de célula
  function contornos(f, w, h, nv) {
    var val = function (x, y) { return x < 0 || y < 0 || x >= w || y >= h ? 0 : f[y * w + x]; };
    var W2 = w + 2, pos = new Map(), viz = new Map();
    function ponto(tipo, x, y) {   // tipo 0 = lado horizontal (x,y)-(x+1,y); 1 = vertical (x,y)-(x,y+1)
      var key = ((y + 1) * W2 + (x + 1)) * 2 + tipo;
      if (!pos.has(key)) {
        var a = val(x, y), b = tipo ? val(x, y + 1) : val(x + 1, y), t = (nv - a) / ((b - a) || 1e-9);
        pos.set(key, tipo ? [x, y + t] : [x + t, y]);
      }
      return key;
    }
    function seg(a, b) { (viz.get(a) || viz.set(a, []).get(a)).push(b); (viz.get(b) || viz.set(b, []).get(b)).push(a); }
    for (var y = -1; y < h; y++) for (var x = -1; x < w; x++) {
      var tl = val(x, y) >= nv, tr = val(x + 1, y) >= nv, brr = val(x + 1, y + 1) >= nv, bl = val(x, y + 1) >= nv;
      var cs = (tl ? 8 : 0) | (tr ? 4 : 0) | (brr ? 2 : 0) | (bl ? 1 : 0);
      if (cs === 0 || cs === 15) continue;
      var T = function () { return ponto(0, x, y); }, B = function () { return ponto(0, x, y + 1); }, Lf = function () { return ponto(1, x, y); }, R = function () { return ponto(1, x + 1, y); };
      var centro = (val(x, y) + val(x + 1, y) + val(x + 1, y + 1) + val(x, y + 1)) / 4 >= nv;
      switch (cs) {
        case 1: case 14: seg(Lf(), B()); break;
        case 2: case 13: seg(B(), R()); break;
        case 3: case 12: seg(Lf(), R()); break;
        case 4: case 11: seg(T(), R()); break;
        case 6: case 9: seg(T(), B()); break;
        case 7: case 8: seg(Lf(), T()); break;
        case 5: if (centro) { seg(T(), Lf()); seg(R(), B()); } else { seg(T(), R()); seg(Lf(), B()); } break;
        case 10: if (centro) { seg(T(), R()); seg(Lf(), B()); } else { seg(Lf(), T()); seg(B(), R()); } break;
      }
    }
    var usado = new Set(), aneis = [];
    viz.forEach(function (_, ini) {
      if (usado.has(ini)) return;
      var anel = [], atual = ini;
      while (atual !== undefined && !usado.has(atual)) {
        usado.add(atual); anel.push(pos.get(atual));
        var vs = viz.get(atual), prox;
        for (var k = 0; k < vs.length; k++) if (!usado.has(vs[k])) { prox = vs[k]; break; }
        atual = prox;
      }
      if (anel.length >= 4) { anel.push(anel[0].slice()); aneis.push(anel); }
    });
    return aneis;
  }
  // anéis → polígonos (externo + buracos), pela profundidade de inclusão
  function montarPoligonos(aneis) {
    var it = aneis.map(function (r) { return { r: r, a: Math.abs(areaAnel(r)), pai: null, prof: 0 }; }).sort(function (a, b) { return b.a - a.a; });
    it.forEach(function (x, i) {
      for (var j = i - 1; j >= 0; j--) if (dentroAnel(x.r[0], it[j].r)) { x.pai = it[j]; x.prof = it[j].prof + 1; break; }
    });
    var pols = [];
    it.forEach(function (x) {
      if (x.prof % 2 === 0) { x.pol = [orientar(x.r, true)]; pols.push(x.pol); }
      else if (x.pai && x.pai.pol) x.pai.pol.push(orientar(x.r, false));
    });
    return pols;
  }
  function orientar(r, externo) { var a = areaAnel(r.map(function (p) { return [p[0], -p[1]]; })); return (a > 0) === externo ? r : r.slice().reverse(); }   // GeoJSON: externo anti-horário

  /* ======================= tela ======================= */
  function visivelManual() { var s = $('manual'); return !!(s && s.classList.contains('active')); }
  function carregarLibs() {
    if (libs) return libs;
    function css(h) { return new Promise(function (ok) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; l.onload = ok; l.onerror = ok; document.head.appendChild(l); }); }
    function js(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('não carregou ' + src)); }; document.head.appendChild(s); }); }
    var L0 = BASE + 'assets/lib/', q = V ? '?v=' + V : '';
    libs = Promise.all([css(L0 + 'leaflet-1.9.4/leaflet.css'), css(L0 + 'leaflet.draw-1.0.4/leaflet.draw.css')])
      .then(function () { return window.L ? null : js(L0 + 'leaflet-1.9.4/leaflet.js'); })
      .then(function () { return window.L && window.L.Draw ? null : js(L0 + 'leaflet.draw-1.0.4/leaflet.draw.js'); })
      .then(function () { return window.turf ? null : js(L0 + 'turf-7.4.0/turf.min.js'); })
      .then(function () { return window.BRASIL_ESTADOS ? null : js(BASE + 'chuva/data/brasil_estados.js' + q).catch(function () { }); })
      .then(function () { return window.Pincel ? null : js(BASE + 'assets/pincel.js' + q).catch(function () { }); })
      .then(function () { return typeof GEO !== 'undefined' ? null : js(BASE + 'previsao/data/geo.js' + q); })
      .then(function () { return window.LayoutMapa ? null : js(BASE + 'assets/layout-mapa.js' + q); })
      .then(function () { return window.MUNICIPIOS_MG ? null : js(BASE + 'alertas/data/municipios.js' + q).catch(function () { }); })
      .then(function () {
        MUNS = window.MUNICIPIOS_MG || null;
        return fetch(BASE + 'reservatorios/barragens/anm.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { ANM = j && Array.isArray(j.barragens) ? j.barragens : null; ANM_DATA = j && j.baixado_em; }).catch(function () { ANM = null; });
      })
      .then(function () { if (!window.L || !window.L.Draw || !window.turf || !window.LayoutMapa) throw new Error('bibliotecas do mapa indisponíveis'); });
    libs.catch(function () { libs = null; });
    return libs;
  }
  function montarMapa() {
    montarMM();
    var mgE = ((window.BRASIL_ESTADOS && BRASIL_ESTADOS.features) || []).filter(function (f) { return f.properties.UF === 'MG'; })[0];
    MG_MASK = mgE ? turf.feature(mgE.geometry) : turf.union(turf.featureCollection(API.MESO.features.map(function (f) { return turf.feature(f.geometry); })));
    map = L.map('mnMapa', { zoomControl: true, attributionControl: false, minZoom: 5, maxZoom: 12, zoomSnap: 0.25, scrollWheelZoom: 'center' });
    map.createPane('mnImg').style.zIndex = 250;
    if (window.BRASIL_ESTADOS) L.geoJSON(BRASIL_ESTADOS, { interactive: false, style: function (f) { return { color: '#000', weight: f.properties.UF === 'MG' ? 1.2 : 0.8, fillColor: '#fff', fillOpacity: f.properties.UF === 'MG' ? 0 : 1 }; } }).addTo(map);
    drawnItems = new L.FeatureGroup().addTo(map);
    var meso = L.geoJSON(API.MESO, { interactive: false, style: { color: '#454545', weight: 1.15, fillOpacity: 0 } }).addTo(map);
    map._mnLimites = meso.getBounds();
    map.fitBounds(map._mnLimites, { padding: [10, 10] });
    map.createPane('lmCidades').style.zIndex = 450; map.createPane('mnRes').style.zIndex = 460;
    API.cidadesPadrao().forEach(function (c) {
      L.circleMarker([c[2], c[1]], { pane: 'lmCidades', interactive: false, radius: 1.9, color: '#1f2328', weight: 0.9, fillColor: '#fff', fillOpacity: 1 })
        .bindTooltip(c[0], { permanent: true, direction: 'bottom', offset: [0, 1], className: 'lm-cidade' }).addTo(map);
    });
    pontosLayer = L.layerGroup().addTo(map);
    legCtl = L.control({ position: 'bottomleft' });
    legCtl.onAdd = function () { return L.DomUtil.create('div', 'mn-leg'); };
    legCtl.addTo(map);
    editorAreas = criarEditorAreas({
      map: map, grupo: drawnItems,
      niveis: function () { return paleta(M(ATUAL).escala); },
      nivelDe: function (l) { return l._level; },
      original: function (l) { return l._orig || Object.assign(l.toGeoJSON(), { properties: { level: l._level } }); },
      estilo: function (id) { return styleFor(nivel(id) || TEND[0]); },
      adicionar: function (f, id) { return addFeature(f, id); },
      aposMudanca: aposMudanca, reordenar: refreshZ, status: setStatus,
      controleDesenho: function () { return drawControl; },
      desenhoAtivo: function () { return !!(drawControl && drawControl.enabled && drawControl.enabled()); }
    });
    map.on(L.Draw.Event.CREATED, function (e) {
      var f = e.layer.toGeoJSON(); editorAreas.empilhar(); var n = addFeature(f, selecionado.id); aposMudanca();
      setStatus(n.length ? 'Área criada (' + esc(selecionado.label) + '). Clique nela para editar; Ctrl+Z desfaz.' : 'O desenho ficou fora de Minas Gerais e não foi adicionado.', n.length ? 'ok' : 'aviso');
    });
    if (window.Pincel) window.Pincel.ligar({ map: map, botaoDesenho: 'mnDraw', estilo: function () { return styleFor(selecionado); }, nivel: function () { return selecionado.label; }, status: function (t) { setStatus(esc(t)); },
      antes: function () { if (drawControl && drawControl.enabled && drawControl.enabled()) drawControl.disable(); if (editorAreas.emEdicao()) editorAreas.cancelar(); } });
    if (MUNS) $('mnMunLista').innerHTML = MUNS.features.map(function (f) { return '<option value="' + esc(titulo1(f.properties.nome)) + '">'; }).join('');
  }
  // troca o mapa que está no editor (guarda o atual e carrega o outro)
  function carregarNoEditor(id) {
    if (editorAreas) { if (editorAreas.emEdicao()) editorAreas.cancelar(); if (drawControl && drawControl.enabled && drawControl.enabled()) drawControl.disable(); }
    if (drawnItems && ATUAL && EST.mapas[ATUAL]) M(ATUAL).areas = features();
    ATUAL = id;
    if (!drawnItems) return;
    drawnItems.clearLayers();
    M(id).areas.forEach(function (f) { if (f && f.properties) addFeature(f, f.properties.level); });
    editorAreas.zerarHistorico();
    escalaEditor(); fundoImg(); refreshZ(); gravar();
  }
  // o que depende da escala do mapa em edição: faixas para desenhar, lista da barra de edição e legenda
  function escalaEditor() {
    var e = M(ATUAL).escala;
    if (!selecionado || selecionado.escala !== e) selecionado = paleta(e)[1];
    var sel = map.getContainer().querySelector('.ea-barra select[data-a="nivel"]');
    if (sel) sel.innerHTML = paleta(e).map(function (n) { return '<option value="' + n.id + '">' + esc(n.label) + '</option>'; }).join('');
    legenda(); niveis();
  }
  function legenda() {
    var d = legCtl && legCtl.getContainer(); if (!d) return;
    var e = M(ATUAL).escala, ls = niveisDe(e).slice().reverse().filter(function (l) { return !(e === 'mm' && l.rank === 0); }), b = baseDe(e);
    d.innerHTML = '<b>' + (e === 'mm' ? 'Faixas (mm)' : 'Faixas') + '</b>' + ls.map(function (l) { return '<div><i style="background:' + l.fill + ';opacity:' + (0.35 + l.ed * 0.65) + '"></i>' + esc(l.label) + '</div>'; }).join('') + '<div><i style="background:' + b.fill + '"></i>' + esc(b.label) + (e === 'mm' ? ' (fundo)' : '') + '</div>';
  }
  function niveis() {
    var e = M(ATUAL).escala;
    $('mnNiveis').innerHTML = paleta(e).map(function (l) {
      return '<button type="button" class="mnNiv' + (selecionado && l.id === selecionado.id ? ' active' : '') + '" data-id="' + l.id + '" title="Faixa do próximo polígono"><span class="mnSw" style="background:' + l.fill + ';opacity:' + (0.35 + l.ed * 0.65) + '"></span>' + esc(l.label) + '</button>';
    }).join('');
    $('mnEscala').querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.dataset.e === e); b.setAttribute('aria-pressed', b.dataset.e === e); });
    $('mnDe').value = M(ATUAL).de; $('mnAte').value = M(ATUAL).ate; $('mnTitulo').value = M(ATUAL).titulo || '';
    $('mnMapaNome').textContent = SUBS[SUB].mapas.length > 1 ? mapaCfg(ATUAL).rotulo : SUBS[SUB].nome.split(' · ')[0];
  }
  function fundoImg() {
    if (imgLayer) { map.removeLayer(imgLayer); imgLayer = null; }
    var im = IMG[ATUAL]; $('mnFundoLbl').hidden = !im;
    if (im && $('mnFundoImg').checked) imgLayer = L.imageOverlay(im.url, im.bounds, { pane: 'mnImg', opacity: 0.55, interactive: false }).addTo(map);
  }
  function pontosEditor() {
    if (!map) return;
    pontosLayer.clearLayers(); if (munLayer) { map.removeLayer(munLayer); munLayer = null; }
    var o = O(SUB);
    if (SUB === 'reserv' || SUB === 'weekly' || SUB === 'accum') API.RESERVOIRS.forEach(function (r) {   // referência: ponto vermelho e a sigla ao lado
      var lado = API.LADO_RES[r[1]], dir = lado === 'esquerda' ? 'left' : lado === 'acima' ? 'top' : 'right';
      L.circleMarker([r[3], r[2]], { pane: 'mnRes', interactive: false, radius: 3.4, color: '#fff', weight: 1, fillColor: '#e60000', fillOpacity: SUB === 'reserv' ? 1 : 0.55 })
        .bindTooltip(r[1], { permanent: true, direction: dir, offset: dir === 'left' ? [-4, 0] : dir === 'top' ? [0, -3] : [4, 0], className: 'mn-sig' + (SUB === 'reserv' ? '' : ' mn-sig-fraco') }).addTo(pontosLayer);
    });
    if (SUB === 'barr' && o.prod !== 'municipio') barragensSel().forEach(function (b) {
      L.marker([b.lat, b.lon], { pane: 'mnRes', interactive: false, icon: L.divIcon({ className: '', iconSize: [14, 14], iconAnchor: [7, 7],
        html: '<div style="width:10px;height:10px;margin:2px;transform:rotate(45deg);background:' + COR_NIVEL[b.nivel] + ';border:1.2px solid #1a1a1a"></div>' }) })
        .bindTooltip(titulo1(b.nome.replace(/^barragem\s+/i, '')) + ' · N' + b.nivel, { permanent: true, direction: 'right', offset: [6, 0], className: 'mn-sig' }).addTo(pontosLayer);
    });
    if (SUB === 'barr' && o.prod === 'municipio') { var m = munSel(); if (m) { munLayer = L.geoJSON(m.geometry, { interactive: false, style: { color: '#c0392b', weight: 2.5, fillOpacity: 0 } }).addTo(map); } }
  }
  function opcoes() {
    var o = O(SUB);
    $('mnFonte').value = o.fonte || ''; $('mnCidades').checked = o.cidades !== false; $('mnPontos').checked = o.pontos !== false;
    $('mnPontosLbl').parentElement.hidden = !(SUB === 'reserv' || (SUB === 'barr' && o.prod !== 'municipio'));
    $('mnPontosLbl').textContent = SUB === 'barr' ? 'Nomes das barragens' : 'Reservatórios (siglas)';
    $('mnBarrOpc').hidden = SUB !== 'barr';
    if (SUB === 'barr') {
      $('mnProd').value = o.prod === 'municipio' ? 'municipio' : 'barragens';
      $('mnNivBox').hidden = o.prod === 'municipio'; $('mnMunBox').hidden = o.prod !== 'municipio';
      [3, 2, 1].forEach(function (n) { $('mnN' + n).checked = (o.nv || []).indexOf(n) >= 0; });
      $('mnMun').value = o.mun || '';
      var bs = barragensSel();
      $('mnBarrInfo').textContent = o.prod === 'municipio' ? (munSel() ? '' : 'Digite o nome de um município de Minas Gerais.') : ANM ? bs.length + ' barragens nos níveis marcados (ANM/SIGBM' + (ANM_DATA ? ', arquivo de ' + String(ANM_DATA).slice(8, 10) + '/' + String(ANM_DATA).slice(5, 7) : '') + ').' : 'Lista da ANM indisponível.';
    }
  }
  function chips() {
    var S = SUBS[SUB];
    $('mnChips').hidden = S.mapas.length < 2;
    $('mnChips').innerHTML = S.mapas.map(function (c) {
      var n = (c.id === ATUAL && drawnItems ? drawnItems.getLayers().length : M(c.id).areas.length);
      return '<button type="button" class="mnChip' + (c.id === ATUAL ? ' active' : '') + '" data-mapa="' + c.id + '"><b>' + esc(c.rotulo) + '</b><span>' + esc(periodo(M(c.id).de, M(c.id).ate)) + ' · ' + (n ? n + (n > 1 ? ' áreas' : ' área') : 'vazio') + '</span></button>';
    }).join('');
    document.querySelectorAll('#mnDir .mnPrevCard').forEach(function (cd) { cd.classList.toggle('active', cd.dataset.mapa === ATUAL); });
  }
  // monta a coluna das prévias (uma por produto da sub-aba) e os botões de arquivo (escondidos pela ponte, como nas outras abas)
  function previas() {
    var S = SUBS[SUB];
    $('mnDir').innerHTML = S.mapas.map(function (c) {
      return '<div class="card mnPrevCard" data-mapa="' + c.id + '"><div class="mnPrevTop"><div><b>Mapa final' + (S.mapas.length > 1 ? ' · ' + esc(c.rotulo) : '') + '</b><span id="mnPrevInf_' + c.id + '" class="small"></span></div>' +
        '<button type="button" class="secondary mnPngBtn" id="mnPng_' + c.id + '" disabled>PNG</button></div><div id="mnPrev_' + c.id + '" class="lmPrev" title="' + (S.mapas.length > 1 ? 'Clique para editar este mapa' : '') + '"></div></div>';
    }).join('');
    S.mapas.forEach(function (c) { $('mnPng_' + c.id).addEventListener('click', function (e) { e.stopPropagation(); png(c.id, e.currentTarget); }); });
    $('mnCsvBox').innerHTML = '<button type="button" class="secondary" id="mnCsv_' + SUB + '" disabled>CSV da tabela</button>';
    $('mnCsv_' + SUB).addEventListener('click', csv);
    $('mnTabTit').textContent = S.tabela === 'meso' ? 'Faixas por mesorregião · ' + S.mapas.map(function (c) { return c.rotulo; }).join(' · ') : S.tabela === 'barr' ? 'Barragens / município' : 'Faixa em cada reservatório';
  }
  // abre a sub-aba no modo Manual
  function abrirSub(sub, mapaId) {
    SUB = SUBS[sub] ? sub : 'reserv'; EST.sub = SUB; gravar();
    var marcar = function () {   // a sub-aba Barragens é criada pelo barragens.js e pode chegar um pouco depois
      var tab = document.querySelector('.tabs .tab[data-tab="' + SUB + '"]'); if (!tab) return false;
      document.querySelectorAll('.tabs .tab').forEach(function (x) { x.classList.remove('active'); }); tab.classList.add('active'); return true;
    };
    if (!marcar()) setTimeout(marcar, 800);
    document.querySelectorAll('.panel').forEach(function (x) { x.classList.remove('active'); });
    $('manual').classList.add('active');
    $('mnSubNome').textContent = SUBS[SUB].nome;
    previas(); opcoes();
    var alvo = mapaId || (SUBS[SUB].mapas.some(function (c) { return c.id === ATUAL; }) ? ATUAL : SUBS[SUB].mapas[0].id);
    if (!pronto) { setStatus('Carregando o mapa de trabalho…'); }
    carregarLibs().then(function () {
      if (!pronto) { montarMapa(); pronto = true; }
      ATUAL = null; carregarNoEditor(alvo); opcoes(); pontosEditor(); chips();
      setTimeout(function () { map.invalidateSize(); map.fitBounds(map._mnLimites, { padding: [10, 10] }); }, 30);
      var n = M(alvo).areas.length;
      setStatus(n ? n + (n > 1 ? ' áreas recuperadas' : ' área recuperada') + ' deste navegador. Clique numa área para editar.' : 'Escolha a faixa e clique em “Desenhar área” (ou use o Pincel), ou importe o PNG da ferramenta Chuva.');
      gerar();
    }).catch(function (e) { setStatus('Não foi possível carregar o mapa de trabalho: ' + esc(e.message) + '. Recarregue a página.', 'erro'); });
  }
  function trocarMapa(id) { if (id === ATUAL) return; carregarNoEditor(id); chips(); setStatus('Editando o mapa ' + esc(mapaCfg(id).rotulo) + '.'); agendar(); }

  /* ---------- confirmação dentro da página (sem janelas do navegador) ---------- */
  function confirmar(html, rotuloOk, fn) {
    var c = $('mnConf');
    c.innerHTML = '<span>' + html + '</span><button type="button" class="primary" data-c="ok">' + esc(rotuloOk) + '</button><button type="button" class="ghost" data-c="no">Cancelar</button>';
    c.hidden = false;
    c.querySelector('[data-c=ok]').onclick = function () { c.hidden = true; fn(); };
    c.querySelector('[data-c=no]').onclick = function () { c.hidden = true; setStatus('Nada foi alterado.'); };
  }
  function trocarEscala(e) {
    var m = M(ATUAL); if (m.escala === e) return;
    var fazer = function () {
      editorAreas.cancelar(); drawnItems.clearLayers(); editorAreas.zerarHistorico();
      m.escala = e; m.areas = []; delete IMG[ATUAL];
      escalaEditor(); fundoImg(); aposMudanca();
      setStatus('Escala: ' + (e === 'mm' ? '12 faixas em mm (as mesmas dos mapas automáticos)' : '5 faixas da Tendência') + '.', 'ok');
    };
    var n = drawnItems.getLayers().length;
    if (n) confirmar('Trocar a escala apaga as <b>' + n + '</b> áreas deste mapa (as faixas são diferentes).', 'Trocar e apagar', fazer); else fazer();
  }
  function importar(file) {
    if (!file) return;
    var alvo = ATUAL;
    setStatus('Lendo ' + esc(file.name) + '… (alguns segundos)', 'lendo');
    lerImagem(file).then(function (G) {
      var t0 = performance.now(), feats = vetorizar(G);
      var aplicar = function () {
        if (ATUAL !== alvo) trocarMapa(alvo);
        var m = M(alvo), mesma = m.escala === 'tend';
        editorAreas.cancelar();
        if (mesma) editorAreas.empilhar(); else editorAreas.zerarHistorico();   // o Ctrl+Z só volta se a escala não mudou
        drawnItems.clearLayers(); m.escala = 'tend'; escalaEditor();
        IMG[alvo] = { url: G.fundo, nome: G.nome, bounds: G.limites };
        feats.forEach(function (f) { addFeature(f, f.properties.level); });
        aposMudanca(); $('mnFundoImg').checked = true; fundoImg();
        var lidas = TEND.map(function (l, i) { return { l: l, a: G.area[i + 1] }; }).filter(function (x) { return x.a > 0; }).reverse().map(function (x) { return esc(x.l.label) + ' ' + (x.a * 100).toFixed(x.a < 0.1 ? 1 : 0) + '%'; });
        var txt = '<b>' + feats.length + ' áreas importadas</b> de ' + esc(G.nome) + ' (' + (lidas.join(' · ') || 'nenhuma faixa: tudo sem previsão') + ' de Minas). A imagem ficou por baixo para conferir; clique numa área para ajustar. Confira o período do mapa.';
        if (G.incerto > 0.25) setStatus(txt + ' <b>Atenção:</b> ' + Math.round(G.incerto * 100) + '% de Minas ficou sem cor reconhecida (mapa de fundo carregado ou imagem alterada); confira com cuidado.', 'aviso');
        else setStatus(txt, 'ok');
        console.info('importação: vetorização em', Math.round(performance.now() - t0), 'ms');
      };
      var n = drawnItems.getLayers().length;
      if (n) confirmar('Este mapa já tem <b>' + n + '</b> áreas. Importar <b>' + esc(G.nome) + '</b> substitui todas' + (M(alvo).escala === 'tend' ? ' (Ctrl+Z volta)' : '') + '.', 'Substituir', aplicar); else aplicar();
    }).catch(function (e) { setStatus('Não foi possível importar: ' + esc(e.message) + '.', 'erro'); });
  }

  /* ======================= modo Automático | Manual ======================= */
  var MODO = 'auto';
  try { MODO = localStorage.getItem(MEM_MODO) === 'manual' ? 'manual' : 'auto'; } catch (e) { }
  function subAtiva() { var t = document.querySelector('.tabs .tab.active'); return t && SUBS[t.dataset.tab] ? t.dataset.tab : 'reserv'; }
  function definirModo(m, sub) {
    MODO = m; try { localStorage.setItem(MEM_MODO, m); } catch (e) { }
    document.body.classList.toggle('modo-manual', m === 'manual');
    document.querySelectorAll('#mnModo button').forEach(function (b) { var on = b.dataset.modo === m; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    var s = sub || subAtiva();
    if (m === 'manual') {
      if (editorAreas) setTimeout(function () { map.invalidateSize(); }, 30);
      abrirSub(s);
    } else {
      if (pronto && ATUAL) { if (editorAreas.emEdicao()) editorAreas.cancelar(); M(ATUAL).areas = features(); gravar(); }
      $('manual').classList.remove('active');
      var t = document.querySelector('.tabs .tab[data-tab="' + s + '"]') || document.querySelector('.tabs .tab');
      if (t) t.click();
    }
    ajustarTopo();
  }
  function ajustarTopo() { var h = document.querySelector('body > header'); if (h) document.documentElement.style.setProperty('--mnTopo', (h.offsetHeight + 12) + 'px'); }

  function montar() {
    var tabs = document.querySelector('.tabs'), main = document.querySelector('main');
    if (!tabs || !main) return;
    // seletor do modo, acima das sub-abas
    var modo = document.createElement('div'); modo.id = 'mnModo'; modo.className = 'mnModo'; modo.setAttribute('role', 'group'); modo.setAttribute('aria-label', 'Modo da ferramenta');
    modo.innerHTML = '<button type="button" data-modo="auto"><b>Automático</b><span>modelo ou imagens do CPC</span></button>' +
      '<button type="button" data-modo="manual"><b>Manual <i class="mnTeste">teste</i></b><span>desenho do meteorologista ou mapa da Chuva</span></button>';
    tabs.parentNode.insertBefore(modo, tabs);
    modo.addEventListener('click', function (e) { var b = e.target.closest('[data-modo]'); if (b && b.dataset.modo !== MODO) definirModo(b.dataset.modo); });
    // no Manual, o clique numa sub-aba abre o espaço manual dela (os cliques do app.js e do barragens.js não rodam)
    tabs.addEventListener('click', function (e) {
      var t = e.target.closest('.tab'); if (!t || MODO !== 'manual' || !SUBS[t.dataset.tab]) return;   // 14/12: a aba Relatório (PDF) segue o próprio clique
      e.stopImmediatePropagation(); e.preventDefault();
      document.querySelectorAll('.tabs .tab').forEach(function (x) { x.classList.remove('active'); }); t.classList.add('active');
      if (SUBS[t.dataset.tab]) { if (pronto && ATUAL) M(ATUAL).areas = features(); abrirSub(t.dataset.tab); }
    }, true);
    main.querySelectorAll(':scope > .notice, :scope > .card').forEach(function (el) { el.classList.add('mnSoAuto'); });
    estilo();
    var sec = document.createElement('section'); sec.id = 'manual'; sec.className = 'panel';
    var icImp = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>';
    sec.innerHTML =
      '<div class="card mnCab"><div><div class="mnSobre">Manual · <span class="mnTeste">teste</span></div><h2 id="mnSubNome"></h2>' +
      '<div class="small">Desenhe as áreas ou importe o mapa da ferramenta Chuva; o mapa final e a tabela saem no padrão da ferramenta. Tudo fica guardado neste navegador.</div></div>' +
      '<div id="mnChips" class="mnChips" role="tablist" aria-label="Mapa em edição"></div></div>' +
      '<div class="mnCorpo"><div class="mnEsq">' +
      '<div class="card mnTrab">' +
      '<div class="mnBar"><div class="mnTitTrab"><span class="small">Mapa de trabalho</span><b id="mnMapaNome"></b></div>' +
      '<div class="mnPer"><label for="mnDe">De (09h)</label><input type="date" id="mnDe"><label for="mnAte">até o dia</label><input type="date" id="mnAte"></div>' +
      '<div class="mnSeg" id="mnEscala" role="group" aria-label="Escala"><span class="small">Escala</span><button type="button" data-e="tend" title="As 5 faixas da Tendência da ferramenta Chuva">5 faixas · Tendência</button><button type="button" data-e="mm" title="As 12 faixas em mm dos mapas automáticos">12 faixas · mm</button></div></div>' +
      '<div class="mnBar mnBar2"><div id="mnNiveis" class="mnNiveis"></div>' +
      '<div class="mnAcoes"><button type="button" id="mnDraw" class="primary">Desenhar área</button>' +
      '<label class="mnBtnArq" title="PNG do mapa da Chuva ou da Tendência, como baixado da ferramenta Chuva (3508 × 2480 px)">' + icImp + 'Importar PNG da Chuva<input type="file" id="mnArq" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden></label>' +
      '<button type="button" id="mnLimpar" class="ghost">Limpar</button></div></div>' +
      '<div id="mnConf" class="mnConf" hidden></div>' +
      '<div id="mnMapa"></div>' +
      '<div class="mnRodape"><div id="mnStatus" class="status small">Abrindo…</div><label class="check" id="mnFundoLbl" hidden><input type="checkbox" id="mnFundoImg" checked> Mostrar a imagem importada por baixo</label></div>' +
      '</div>' +
      '<div class="card mnOpc"><div class="mnOpcGrid">' +
      '<div><label for="mnTitulo">Título deste mapa</label><input type="text" id="mnTitulo" placeholder=""><div class="small">Vazio = automático, como nos mapas automáticos.</div></div>' +
      '<div><label for="mnFonte">Fonte (créditos do mapa)</label><input type="text" id="mnFonte" placeholder="ex.: GFS e ECMWF (rodada 00Z), análise do meteorologista"></div>' +
      '<div class="mnChecks"><label class="check"><input type="checkbox" id="mnCidades"> Cidades de referência</label><label class="check"><input type="checkbox" id="mnPontos"> <span id="mnPontosLbl">Reservatórios (siglas)</span></label></div>' +
      '</div>' +
      '<div id="mnBarrOpc" class="mnOpcGrid" hidden><div><label for="mnProd">Produto</label><select id="mnProd"><option value="barragens">Barragens (lista da ANM)</option><option value="municipio">Município (ex.: Brumadinho)</option></select></div>' +
      '<div id="mnNivBox"><label>Níveis de emergência</label><div class="mnNv"><label class="check"><input type="checkbox" id="mnN3"> N3</label><label class="check"><input type="checkbox" id="mnN2"> N2</label><label class="check"><input type="checkbox" id="mnN1"> N1</label></div></div>' +
      '<div id="mnMunBox" hidden><label for="mnMun">Município</label><input type="text" id="mnMun" list="mnMunLista" autocomplete="off"><datalist id="mnMunLista"></datalist></div>' +
      '<div class="small" id="mnBarrInfo"></div></div>' +
      '</div></div>' +
      '<div class="mnDir" id="mnDir"></div></div>' +
      '<div class="card tableCard mnTab"><div class="mnTabTop"><div class="prevTitle" id="mnTabTit"></div><div id="mnCsvBox"></div></div><div id="mnTabResumo" class="status small" hidden></div>' +
      '<div class="scroll"><table><thead id="mnCab"></thead><tbody id="mnTabela"></tbody></table></div><div class="small" id="mnTabNota" style="margin-top:6px"></div></div>';
    main.appendChild(sec);

    $('mnChips').addEventListener('click', function (e) { var b = e.target.closest('[data-mapa]'); if (b) trocarMapa(b.dataset.mapa); });
    $('mnDir').addEventListener('click', function (e) { var c = e.target.closest('.mnPrevCard'); if (c && !e.target.closest('button') && pronto) trocarMapa(c.dataset.mapa); });
    $('mnNiveis').addEventListener('click', function (e) { var b = e.target.closest('[data-id]'); if (b) { selecionado = nivel(b.dataset.id); niveis(); setStatus('Próxima área: ' + esc(selecionado.label) + '.'); } });
    $('mnEscala').addEventListener('click', function (e) { var b = e.target.closest('[data-e]'); if (b && pronto) trocarEscala(b.dataset.e); });
    $('mnDraw').addEventListener('click', function () {
      if (!map) return;
      if (editorAreas.emEdicao()) editorAreas.cancelar();
      drawControl = new L.Draw.Polygon(map, { allowIntersection: false, showArea: false, shapeOptions: styleFor(selecionado) }); drawControl.enable();
      setStatus('Desenhando ' + esc(selecionado.label) + '… clique ponto a ponto e feche no 1º ponto.');
    });
    $('mnLimpar').addEventListener('click', function () {
      var n = drawnItems ? drawnItems.getLayers().length : 0; if (!n) { setStatus('Este mapa não tem áreas.'); return; }
      confirmar('Apagar as <b>' + n + '</b> áreas de <b>' + esc(mapaCfg(ATUAL).rotulo) + '</b>?', 'Apagar', function () {
        editorAreas.cancelar(); editorAreas.empilhar(); drawnItems.clearLayers(); delete IMG[ATUAL]; fundoImg(); aposMudanca(); setStatus('Áreas apagadas (Ctrl+Z desfaz).');
      });
    });
    $('mnArq').addEventListener('change', function (e) { var f = e.target.files[0]; e.target.value = ''; if (pronto) importar(f); });
    $('mnFundoImg').addEventListener('change', fundoImg);
    function data(campo) { return function () { var v = $(campo === 'de' ? 'mnDe' : 'mnAte').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return; var m = M(ATUAL); m[campo] = v; if (m.ate < m.de) { if (campo === 'de') m.ate = v; else m.de = v; } $('mnDe').value = m.de; $('mnAte').value = m.ate; gravar(); chips(); agendar(); }; }
    $('mnDe').addEventListener('change', data('de')); $('mnAte').addEventListener('change', data('ate'));
    $('mnTitulo').addEventListener('input', function () { M(ATUAL).titulo = $('mnTitulo').value; gravar(); agendar(); });
    $('mnFonte').addEventListener('input', function () { O(SUB).fonte = $('mnFonte').value; gravar(); agendar(); });
    $('mnCidades').addEventListener('change', function () { O(SUB).cidades = $('mnCidades').checked; gravar(); agendar(); });
    $('mnPontos').addEventListener('change', function () { O(SUB).pontos = $('mnPontos').checked; gravar(); agendar(); });
    $('mnProd').addEventListener('change', function () { O('barr').prod = $('mnProd').value; gravar(); opcoes(); pontosEditor(); agendar(); });
    [3, 2, 1].forEach(function (n) { $('mnN' + n).addEventListener('change', function () { O('barr').nv = [3, 2, 1].filter(function (k) { return $('mnN' + k).checked; }); gravar(); opcoes(); pontosEditor(); agendar(); }); });
    $('mnMun').addEventListener('change', function () {
      O('barr').mun = $('mnMun').value; gravar(); opcoes(); pontosEditor(); agendar();
      var m = munSel(); if (m && map) map.fitBounds(L.geoJSON(m.geometry).getBounds(), { padding: [60, 60], maxZoom: 10 });
    });
    window.addEventListener('resize', ajustarTopo);
    lerMem();
    // começa no modo guardado; no Automático nada muda na página
    document.querySelectorAll('#mnModo button').forEach(function (b) { b.classList.toggle('active', b.dataset.modo === MODO); b.setAttribute('aria-pressed', b.dataset.modo === MODO); });
    if (MODO === 'manual') setTimeout(function () { definirModo('manual', SUBS[EST.sub] ? EST.sub : null); }, 0);
    setTimeout(ajustarTopo, 0);
  }
  function estilo() {
    var st = document.createElement('style');
    st.textContent =
      // seletor de modo
      '.mnModo{display:inline-flex;gap:4px;margin-top:14px;padding:4px;background:#eef3f9;border:1px solid var(--line);border-radius:12px}' +
      '.mnModo button{display:flex;flex-direction:column;align-items:flex-start;gap:1px;background:transparent;border:0;border-radius:9px;padding:7px 16px;color:#3b4d66;cursor:pointer;text-align:left}' +
      '.mnModo button b{font-size:14px;display:flex;align-items:center;gap:6px}.mnModo button span{font-size:11.5px;font-weight:500;opacity:.8}' +
      '.mnModo button:hover{background:#fff}.mnModo button.active{background:var(--accent);color:#fff;box-shadow:0 1px 4px rgba(0,40,90,.25)}' +
      '.mnTeste{font-style:normal;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;background:#e0a100;color:#fff;border-radius:999px;padding:1px 6px}' +
      'body.modo-manual main>.mnSoAuto{display:none}' +
      'body.modo-manual .tabs .tab.active{box-shadow:inset 0 -3px 0 #e0a100}' +
      // cabeçalho do espaço manual
      '#manual .mnCab{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin-bottom:14px}' +
      '#manual .mnCab h2{margin:2px 0 4px;font-size:18px}#manual .mnSobre{font-size:12px;font-weight:700;color:#9a6a00;text-transform:uppercase;letter-spacing:.04em;display:flex;align-items:center;gap:6px}' +
      '#manual .mnChips{display:flex;gap:8px;flex-wrap:wrap}' +
      '#manual .mnChip{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:150px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:8px 12px;cursor:pointer;color:#25354a;text-align:left}' +
      '#manual .mnChip b{font-size:14px}#manual .mnChip span{font-size:11.5px;font-weight:500;color:var(--muted)}#manual .mnChip:hover{border-color:#9fb6d6;background:#f6faff}' +
      '#manual .mnChip.active{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent);background:#eef6fc}' +
      // corpo
      '#manual .mnCorpo{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(340px,1fr);gap:16px;align-items:start}' +
      '#manual .mnDir{display:grid;gap:14px;position:sticky;top:var(--mnTopo,140px);max-height:calc(100vh - var(--mnTopo,140px) - 12px);overflow:auto;padding-right:2px}' +
      '@media(max-width:1250px){#manual .mnCorpo{grid-template-columns:1fr}#manual .mnDir{position:static;max-height:none;grid-template-columns:repeat(auto-fit,minmax(320px,1fr))}}' +
      '#manual .mnDir .card{margin:0}' +
      '#manual .mnTrab{padding:12px 14px}' +
      '#manual .mnBar{display:flex;align-items:center;gap:10px 18px;flex-wrap:wrap;margin-bottom:10px}' +
      '#manual .mnTitTrab{display:flex;flex-direction:column;line-height:1.15;margin-right:auto}#manual .mnTitTrab b{font-size:16px;color:var(--text)}' +
      '#manual .mnPer{display:flex;align-items:center;gap:6px}#manual .mnPer label{margin:0;font-size:12px;color:var(--muted);font-weight:700}#manual .mnPer input{width:auto;padding:6px 8px;font-size:13px}' +
      '#manual .mnSeg{display:inline-flex;align-items:center;gap:0;border:1px solid var(--line);border-radius:9px;overflow:hidden;background:#fff}' +
      '#manual .mnSeg .small{padding:0 8px;font-weight:700}#manual .mnSeg button{border-radius:0;background:#fff;color:#25354a;padding:7px 11px;font-size:12.5px;border-left:1px solid var(--line)}' +
      '#manual .mnSeg button.active{background:var(--accent);color:#fff}' +
      '#manual .mnBar2{align-items:flex-start}#manual .mnNiveis{display:flex;flex-wrap:wrap;gap:6px;flex:1 1 380px}' +
      '#manual .mnNiv{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid var(--line);color:#25354a;font-size:12.5px;font-weight:700;padding:6px 10px;border-radius:999px;white-space:nowrap}' +
      '#manual .mnNiv:hover{background:#f3f8fd}#manual .mnNiv.active{border-color:var(--accent);box-shadow:inset 0 0 0 2px var(--accent);background:#eef6fc}' +
      '#manual .mnAcoes{display:flex;gap:6px;flex-wrap:wrap;align-items:center}#manual .mnAcoes>*{height:36px}' +
      '#manual #pincelBtn{border:1px solid var(--line);background:#fff;color:#25354a;padding:0 12px;border-radius:9px;font-weight:700;font-size:13px}' +
      '#manual .mnBtnArq{display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer;border:1px solid var(--line);border-radius:9px;padding:0 12px;font-size:13px;font-weight:700;background:#fff;color:#25354a}' +
      '#manual .mnBtnArq:hover,#manual #pincelBtn:hover{background:#f3f8fd}' +
      '#manual .mnConf{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#fff8e6;border:1px solid #f0c766;border-radius:9px;padding:8px 10px;margin-bottom:10px;font-size:13px}#manual .mnConf span{margin-right:auto}' +
      // o mapa é um contexto de empilhamento próprio: as camadas do Leaflet (z-index 400+) não passam por cima do cabeçalho fixo
      '#manual #mnMapa{position:relative;z-index:0;isolation:isolate;overflow:hidden;height:clamp(520px,calc(100vh - var(--mnTopo,140px) - 190px),820px);border:1px solid var(--line);border-radius:10px;background:#fff}' +
      '#manual .mnRodape{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-top:8px}#manual .mnRodape .status{flex:1 1 420px;margin:0}#manual .mnRodape .check{margin:6px 0}' +
      '#manual #mnStatus.mn-ok{background:#eefaf2;border-color:#9fd7b4}#manual #mnStatus.mn-aviso{background:#fff8e6;border-color:#f0c766}#manual #mnStatus.mn-erro{background:#fff1f0;border-color:#f1a7a1;color:#8a1c12}' +
      '#manual .mnOpc{margin-top:14px}#manual .mnOpcGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:4px 16px;align-items:start}#manual .mnOpcGrid label{margin-top:6px}' +
      '#manual .mnChecks{padding-top:22px}#manual .mnChecks .check{margin:4px 0}#manual #mnBarrOpc{margin-top:8px;border-top:1px solid var(--line);padding-top:6px}#manual .mnNv{display:flex;gap:14px}#manual .mnNv .check{margin:6px 0}' +
      '#manual .mnPrevCard{padding:10px 12px;cursor:pointer;transition:box-shadow .15s,border-color .15s}#manual .mnPrevCard:hover{border-color:#9fb6d6}' +
      '#manual .mnPrevCard.active{border-color:var(--accent);box-shadow:0 0 0 2px rgba(0,108,191,.18)}' +
      '#manual .mnPrevTop{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}#manual .mnPrevTop b{display:block;font-size:13px}#manual .mnPrevTop .small{display:block}' +
      '#manual .mnPngBtn{padding:6px 10px}#manual .lmPrev img{width:100%;display:block}' +
      '#manual .mnTab{margin-top:16px}#manual .mnTabTop{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px}#manual .mnTabTop .prevTitle{margin:0;font-size:15px}' +
      '#manual #mnTabResumo{margin:0 0 10px}#manual .mnTab .scroll{max-height:none}' +
      '#manual .mnSw{display:inline-block;width:14px;height:11px;border-radius:2px;border:1px solid rgba(0,0,0,.25);margin-right:6px;vertical-align:-1px;flex:none}' +
      // camadas do mapa de trabalho
      '.leaflet-tooltip.lm-cidade{background:transparent;border:0;box-shadow:none;padding:0;color:#092b6a;font:700 12px Arial,"Liberation Sans",Helvetica,sans-serif;text-shadow:1px 1px 0 #fff,-1px -1px 0 #fff,1px -1px 0 #fff,-1px 1px 0 #fff,0 1px 0 #fff,0 -1px 0 #fff}.leaflet-tooltip.lm-cidade:before{display:none}' +
      '.leaflet-tooltip.mn-sig{background:transparent;border:0;box-shadow:none;padding:0;color:#1f2328;font:700 12px Arial,"Liberation Sans",Helvetica,sans-serif;text-shadow:1px 1px 0 #fff,-1px -1px 0 #fff,1px -1px 0 #fff,-1px 1px 0 #fff,0 1px 0 #fff,0 -1px 0 #fff}.leaflet-tooltip.mn-sig:before{display:none}.leaflet-tooltip.mn-sig-fraco{opacity:.6!important}' +
      '.mn-leg{background:rgba(255,255,255,.94);border:1px solid #9fb6d6;border-radius:8px;padding:7px 9px;font:12px Arial,Helvetica,sans-serif;color:#0f2a4a;box-shadow:0 1px 6px rgba(0,0,0,.15);line-height:1.45;max-height:300px;overflow:auto}' +
      '.mn-leg b{display:block;margin-bottom:3px}.mn-leg i{display:inline-block;width:14px;height:11px;border:1px solid rgba(0,0,0,.25);border-radius:2px;margin-right:6px;vertical-align:-1px}' +
      '#manual [hidden]{display:none!important}';
    document.head.appendChild(st);
  }
  window.ReservManual = {   // conferência no console e nos testes
    modo: function () { return MODO; }, estado: function () { return EST; }, atual: function () { return ATUAL; },
    linhas: function (id) { return linhasPontos(id || ATUAL); }, meso: function (id) { return mesoStats(id || ATUAL); }, opMapa: function (id) { return opMapa(id || ATUAL); },
    importar: function (f) { importar(f); }, definirModo: definirModo, trocarMapa: trocarMapa,
    // 14/12/2026: para o Relatório (PDF) (reservatorios/relatorio.js)
    preparar: function () {
      return carregarLibs().then(function () {   // sem abrir o Manual: escala em mm e o contorno de Minas (o resto do montarMapa não é preciso)
        if (!MM.length) montarMM();
        if (!MG_MASK) { var mgE = ((window.BRASIL_ESTADOS && BRASIL_ESTADOS.features) || []).filter(function (f) { return f.properties.UF === 'MG'; })[0];
          MG_MASK = mgE ? turf.feature(mgE.geometry) : turf.union(turf.featureCollection(API.MESO.features.map(function (f) { return turf.feature(f.geometry); }))); }
      });
    }, nomeRank: function (id, r) { return nomeRank(id, r); },
    nAreas: function (id) { return id === ATUAL && drawnItems ? drawnItems.getLayers().length : M(id).areas.length; },
    datas: function (id) { var m = M(id); return { de: m.de, ate: m.ate }; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
})();

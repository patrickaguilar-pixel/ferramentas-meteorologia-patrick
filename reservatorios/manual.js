/*
 * Reservatórios · Desenho manual (EM TESTE) — v2, 04/12/2026 (Patrick/Claude)
 *
 * v2: refeito no padrão do editor da ferramenta Chuva/Tendência (pedido do Patrick: a v1 ficou "bagunçada e sem controle").
 *   - SAIU o "Puxar do modelo" (as faixas do modelo viravam dezenas de áreas difíceis de editar).
 *   - O editor de áreas é o MESMO da Chuva (copiado de chuva/app-drive.js, criarEditorAreas, sem mudança): clicar numa área
 *     para editar (vértices, ponto do meio cria vértice, clique no vértice remove), Mover, trocar a faixa, Concluir (Enter),
 *     Cancelar (Esc), Excluir, Desfazer (Ctrl+Z); barras flutuantes no mapa; bordas suaves (spline) como na Chuva.
 *   - Mapa de trabalho igual ao da Chuva: estados (fora de Minas em branco), mesorregiões, nomes das cidades de referência
 *     e os reservatórios (sigla), legenda das faixas no canto do mapa.
 *   - Faixas: as 5 da Tendência da Chuva (mesmas cores e transparências). Em sobreposição, a faixa MAIOR prevalece
 *     (no mapa final a menor é recortada pela maior, como no recorte de sobreposições da Chuva).
 *   - Ponto de partida opcional: "Puxar da Tendência (Chuva)" (o que foi salvo com "Salvar neste navegador" na Chuva,
 *     no mesmo navegador) ou um arquivo GeoJSON.
 *   - Produtos (pedido do Patrick): Reservatórios, Barragens (lista automática da ANM, níveis N3/N2/N1, como na aba
 *     Barragens e municípios) e Município (ex.: Brumadinho). Muda o que aparece no mapa e a tabela:
 *       Reservatórios: faixa em cada reservatório; na divisa (no rio, fora do contorno de Minas), a maior faixa a até 20 km;
 *       Barragens: faixa em cada barragem (mesma regra); Município: maior faixa e faixa predominante (por área) no município.
 *   - Campo "Fonte" (vai nos créditos do mapa).
 * Usa só leitura de window.RESERV_API (app.js). Leaflet, Leaflet.draw, Turf, Pincel e o contorno dos estados são
 * carregados ao abrir a aba.
 */
(function () {
  'use strict';
  var API = window.RESERV_API;
  if (!API || document.getElementById('manual')) return;
  var BASE = window.BASE_DADOS || '../';
  var V = ((document.currentScript && document.currentScript.src || '').match(/[?&]v=([^&]+)/) || [])[1] || '';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MEM = 'reserv-manual-v2';
  var COR_NIVEL = { 3: '#d7191c', 2: '#fd8d3c', 1: '#ffd92f' };   // mesmas cores da aba Barragens
  var ANM = null, ANM_DATA = '', MUNS = null, munLayer = null, pontosLayer = null;
  function prod() { var el = $('mnProd'); return el ? el.value : 'reservatorios'; }
  function titulo1(t) { return String(t || '').toLowerCase().replace(/(^|[\s-])\S/g, function (m) { return m.toUpperCase(); }).replace(/ (De|Do|Da|Dos|Das|E) /g, function (m) { return m.toLowerCase(); })
    .replace(/\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|B\d+[a-z]?)\b/g, function (m) { return m.toUpperCase(); }); }
  function norm(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim(); }
  function munSel() { if (!MUNS) return null; var n = norm($('mnMun').value); return MUNS.features.filter(function (f) { return norm(f.properties.nome) === n; })[0] || null; }
  function barragensSel() {
    if (!ANM) return [];
    var nv = [3, 2, 1].filter(function (n) { return $('mnN' + n).checked; });
    return ANM.filter(function (b) { return b.uf === 'MG' && nv.indexOf(b.nivel) >= 0 && isFinite(b.lon) && isFinite(b.lat); });
  }

  // as mesmas 5 faixas da Tendência (chuva/app-drive.js, LEVELS)
  var LEVELS = [
    { id: 'nao_significativa', rank: 0, fill: '#A7E3F0', stroke: '#7CC3D3', label: 'Chuva Não Significativa', opacity: 0.5 },
    { id: 'baixo', rank: 1, fill: '#28E3F0', stroke: '#20B7C0', label: '20–40 mm', opacity: 0.6 },
    { id: 'medio', rank: 2, fill: '#21ADF3', stroke: '#178BC4', label: '40–60 mm', opacity: 0.7 },
    { id: 'alto', rank: 3, fill: '#0E6DFA', stroke: '#0B57C8', label: '60–80 mm', opacity: 0.8 },
    { id: 'muitoalto', rank: 4, fill: '#191EB4', stroke: '#111579', label: 'Acima de 80 mm', opacity: 0.9 }];
  var SEM_PREV = { fill: '#ecf4f5', label: 'Sem Previsão de Chuvas' };
  function levelById(id) { return LEVELS.filter(function (x) { return x.id === id; })[0] || LEVELS[0]; }
  function styleFor(l) { return { color: l.stroke, weight: 1.5, fillColor: l.fill, fillOpacity: l.opacity }; }
  var selected = LEVELS[1];

  var map, drawnItems, editorAreas, drawControl, MG_MASK, aberto = false, libs = null;
  function setStatus(t) { var el = $('mnStatus'); if (el) el.textContent = t; }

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
  /* ===================== copiado de chuva/app-drive.js (editor de áreas, sem mudança) ===================== */
/* ===================== Editor de áreas (2026.10.06.1) =====================
   Comum ao Tempo Severo e à Chuva/Tendência (o mesmo código nos dois app-drive.js).
   - Clique numa área pronta: entra em edição (arrastar vértices; arrastar o ponto do meio
     de um lado cria vértice; clicar num vértice o remove), trocar nível, "Mover" a área.
     "Concluir" (Enter) recorta e recalcula UMA vez; "Cancelar" (Esc) volta como estava.
   - Ctrl+Z: desenhando = tira o último ponto; editando = desfaz a última alteração da
     edição; fora disso = desfaz a última ação (área criada, editada, excluída ou limpeza).
   - A área guarda o desenho ORIGINAL (sem o recorte de MG); o recorte é só para mostrar e calcular.
   Depende de Leaflet 1.9 e Leaflet.draw 1.0.4 (já carregados pelas páginas). */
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

  /* ---------------- áreas ---------------- */
  function clipFeature(f) {
    try {
      var sf = suavizarFeature(f), mask = MG_MASK;
      try { var b = turf.bbox(sf), m = 0.05, bc = turf.bboxClip(MG_MASK, [b[0] - m, b[1] - m, b[2] + m, b[3] + m]); if (bc && bc.geometry && bc.geometry.coordinates && bc.geometry.coordinates.length) mask = bc; } catch (e) { }
      return turf.intersect(turf.featureCollection([sf, mask]));
    } catch (e) { console.warn('recorte', e); return null; }
  }
  function addFeature(f, id) {
    var cl = clipFeature(f); if (!cl) return [];
    var lv = levelById(id), added = [], orig = JSON.parse(JSON.stringify(f));
    orig.properties = Object.assign({}, orig.properties || {}, { level: id });
    L.geoJSON(cl, { style: styleFor(lv), onEachFeature: function (ff, l) { l._level = id; l._orig = orig; drawnItems.addLayer(l); editorAreas.ligar(l); added.push(l); } });
    refreshZ(); return added;
  }
  function refreshZ() { LEVELS.forEach(function (lv) { drawnItems.eachLayer(function (l) { if (l._level === lv.id && l.bringToFront) l.bringToFront(); }); }); }
  function features() { var a = []; editorAreas.cadaCamada(function (l) { var f = l._orig ? JSON.parse(JSON.stringify(l._orig)) : l.toGeoJSON(); f.properties = { level: l._level }; a.push(f); }); return a; }
  // áreas como aparecem (recortadas em Minas), uma por camada
  function recortadas() { var a = []; drawnItems.eachLayer(function (l) { var f = l.toGeoJSON(); a.push({ level: l._level, rank: levelById(l._level).rank, geom: f.geometry }); }); return a; }
  function aposMudanca() { refreshZ(); guardar(); agendar(); }

  /* ---------------- faixa em cada reservatório ---------------- */
  function faixaEm(lon, lat) {
    var T = turf, pt = T.point([lon, lat]), melhor = -1, perto = -1, circ = null;
    recortadas().forEach(function (a) {
      if (a.rank <= melhor) return;
      if (T.booleanPointInPolygon(pt, a.geom)) melhor = a.rank;
    });
    if (melhor >= 0) return { rank: melhor, perto: false };
    // reservatório na divisa (no rio): a maior faixa a até 20 km
    recortadas().forEach(function (a) {
      if (a.rank <= perto) return;
      try { circ = circ || T.circle(pt, 20, { units: 'kilometers', steps: 24 }); if (T.booleanIntersects(circ, a.geom)) perto = a.rank; } catch (e) { }
    });
    return { rank: perto, perto: perto >= 0 };
  }
  function linhas() {
    var P = prod();
    if (P === 'municipio') {
      var m = munSel(); if (!m) return [];
      var T = turf, mg = T.feature(m.geometry), aTot = T.area(mg), por = {}, maior = -1;
      visiveis().forEach(function (v) {
        try { var x = T.intersect(T.featureCollection([mg, T.feature(v.geometry)])); if (x) { por[v.rank] = (por[v.rank] || 0) + T.area(x); if (v.rank > maior) maior = v.rank; } } catch (e) { }
      });
      var soma = 0; Object.keys(por).forEach(function (k) { soma += por[k]; });
      var pred = -1, pa = Math.max(0, aTot - soma); Object.keys(por).forEach(function (k) { if (por[k] > pa) { pa = por[k]; pred = +k; } });
      var nome = titulo1(m.properties.nome);
      return [{ nome: nome, sig: '', faixa: maior < 0 ? SEM_PREV.label : LEVELS[maior].label, extra: pred < 0 ? SEM_PREV.label : LEVELS[pred].label, pct: aTot ? Math.round(100 * pa / aTot) : 0, perto: false }];
    }
    var pts = P === 'barragens'
      ? barragensSel().map(function (b) { return { nome: b.nome, sig: titulo1(b.municipio), extra: 'N' + b.nivel, lon: b.lon, lat: b.lat }; })
      : API.RESERVOIRS.map(function (r) { return { nome: r[0], sig: r[1], lon: r[2], lat: r[3] }; });
    return pts.map(function (p) { var f = faixaEm(p.lon, p.lat); p.faixa = f.rank < 0 ? SEM_PREV.label : LEVELS[f.rank].label; p.perto = f.perto; return p; });
  }
  function cabecalho() {
    var P = prod();
    return P === 'municipio' ? ['Município', 'Maior faixa no município', 'Faixa predominante (área)']
      : P === 'barragens' ? ['Barragem', 'Município', 'Nível', 'Faixa'] : ['Reservatório', 'Sigla', 'Faixa'];
  }
  function celulas(l) {
    var P = prod(), dv = l.perto ? ' <span class="small" title="Fora do contorno de Minas (na divisa): faixa da área a até 20 km">· divisa</span>' : '';
    if (P === 'municipio') return [esc(l.nome), esc(l.faixa), esc(l.extra) + ' <span class="small">(' + l.pct + '% da área)</span>'];
    if (P === 'barragens') return [esc(l.nome), esc(l.sig), '<strong>' + esc(l.extra) + '</strong>', esc(l.faixa) + dv];
    return [esc(l.nome), '<strong>' + esc(l.sig) + '</strong>', esc(l.faixa) + dv];
  }

  /* ---------------- mapa final ---------------- */
  function ddmm(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
  function br(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
  function tituloAuto() {
    var de = $('mnDe').value, ate = $('mnAte').value;
    var P = prod(), m = P === 'municipio' ? munSel() : null;
    var t = 'Total Previsto de Precipitação' + (P === 'barragens' ? ' · Barragens' : m ? ' · ' + titulo1(m.properties.nome) : '');
    if (!de || !ate) return t;
    if (de === ate) return t + ' - ' + br(de);
    return t + ' - ' + (de.slice(0, 4) === ate.slice(0, 4) ? ddmm(de) + ' a ' + br(ate) : br(de) + ' a ' + br(ate));
  }
  function validade() {
    var de = $('mnDe').value, ate = $('mnAte').value;
    if (!de || !ate) return '';
    var fim = new Date(ate + 'T12:00:00'); fim.setDate(fim.getDate() + 1);
    var f = fim.toISOString().slice(0, 10);
    return 'VÁLIDO: 09h ' + ddmm(de) + ' às 09h ' + ddmm(f) + ', hora local';
  }
  // a faixa maior prevalece: cada área perde o que estiver coberto por faixa maior (sem misturar as transparências)
  function visiveis() {
    var T = turf, as = recortadas().sort(function (a, b) { return b.rank - a.rank; }), out = [], acima = null;
    as.forEach(function (a) {
      var g = T.feature(a.geom);
      try { if (acima) { var d = T.difference(T.featureCollection([g, acima])); g = d; } } catch (e) { }
      if (g && g.geometry) out.push({ rank: a.rank, geometry: g.geometry });
      try { acima = acima ? T.union(T.featureCollection([acima, T.feature(a.geom)])) : T.feature(a.geom); } catch (e) { }
    });
    return out.sort(function (a, b) { return a.rank - b.rank; });
  }
  function opMapa() {
    var ano = ($('mnAte').value || new Date().toISOString()).slice(0, 4), vs = visiveis(), usados = {};
    vs.forEach(function (v) { usados[v.rank] = 1; });
    var leg = LEVELS.filter(function (l) { return usados[l.rank]; }).sort(function (a, b) { return b.rank - a.rank; })
      .map(function (l) { return { fill: l.fill, opacity: l.opacity, label: l.label }; });
    leg.push({ fill: SEM_PREV.fill, label: SEM_PREV.label });
    var fonte = ($('mnFonte').value || '').trim() || 'Análise do meteorologista', P = prod(), pontos = [], lagos = [];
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
      fundo: '',
      areas: [{ geometry: MG_MASK.geometry, fill: SEM_PREV.fill, strokeWidth: 0 }].concat(vs.map(function (v) { var l = LEVELS[v.rank]; return { geometry: v.geometry, fill: l.fill, opacity: l.opacity, stroke: l.stroke, strokeWidth: 0.15 }; })),
      legenda: leg,
      cidades: $('mnCidades').checked ? API.cidadesPadrao().map(function (c) { return { nome: c[0], lon: c[1], lat: c[2], posicao: API.POS_CIDADE_RES[c[0]] }; }) : [],
      pontos: pontos, lagos: lagos
    };
  }
  var tGer = null;
  function agendar() { clearTimeout(tGer); tGer = setTimeout(gerar, 450); }
  function gerar() {
    if (!aberto || !window.LayoutMapa) return;
    try {
      var op = opMapa(), img = new Image();
      img.alt = op.titulo; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LayoutMapa.svg(op));
      $('mnPrevia').innerHTML = ''; $('mnPrevia').appendChild(img);
      var ls = linhas();
      $('mnCab').innerHTML = '<tr>' + cabecalho().map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr>';
      $('mnTabela').innerHTML = ls.length ? ls.map(function (l) { return '<tr>' + celulas(l).map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('')
        : '<tr><td colspan="4" class="small">' + (prod() === 'municipio' ? 'Escolha um município de Minas Gerais.' : prod() === 'barragens' ? (ANM ? 'Nenhuma barragem nos níveis marcados.' : 'Lista da ANM indisponível.') : '') + '</td></tr>';
      var n = features().length;
      $('mnPng').disabled = $('mnCsv').disabled = !n;
      $('mnResumo').textContent = n ? n + (n > 1 ? ' áreas' : ' área') + ' no mapa.' : 'Nenhuma área ainda.';
    } catch (e) { console.error(e); setStatus('Não foi possível montar o mapa: ' + e.message); }
  }
  function baixar(nome, blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
  function nomeBase() { var P = prod(), m = P === 'municipio' ? munSel() : null; return (P === 'barragens' ? 'Barragens' : m ? titulo1(m.properties.nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_') : 'Reservatorios') + '_manual_' + ($('mnDe').value || '').replace(/-/g, '') + '_a_' + ($('mnAte').value || '').replace(/-/g, ''); }
  function png() {
    var b = $('mnPng'), t = b.textContent; b.disabled = true; b.textContent = 'Gerando PNG…';
    LayoutMapa.png(opMapa()).then(function (blob) { baixar(nomeBase() + '.png', blob); })
      .catch(function (e) { setStatus('Não foi possível gerar o PNG: ' + e.message); })
      .then(function () { b.disabled = false; b.textContent = t; });
  }
  function csv() {
    var q = function (v) { v = String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var P = prod(), ls;
    if (P === 'municipio') ls = [['Município', 'Maior faixa no município', 'Faixa predominante (área)', '% da área']].concat(linhas().map(function (l) { return [l.nome, l.faixa, l.extra, l.pct]; }));
    else ls = [(P === 'barragens' ? ['Barragem', 'Município', 'Nível'] : ['Reservatório', 'Sigla']).concat(['Faixa de chuva prevista', 'Observação', 'Longitude', 'Latitude'])].concat(linhas().map(function (l) {
      return (P === 'barragens' ? [l.nome, l.sig, l.extra] : [l.nome, l.sig]).concat([l.faixa, l.perto ? 'na divisa: faixa a até 20 km' : '', l.lon.toFixed(5).replace('.', ','), l.lat.toFixed(5).replace('.', ',')]); }));
    ls.push(['# Fonte: ' + (($('mnFonte').value || '').trim() || 'Análise do meteorologista')]);
    ls.push([]); ls.push(['# ' + (($('mnTitulo').value || '').trim() || tituloAuto())]); ls.push(['# ' + validade() + ' · desenho do meteorologista (ferramenta em teste)']);
    baixar(nomeBase() + '.csv', new Blob(['﻿' + ls.map(function (l) { return l.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  }

  /* ---------------- guardar neste navegador ---------------- */
  function guardar() {
    if (!editorAreas) return;
    try { localStorage.setItem(MEM, JSON.stringify({ areas: features(), de: $('mnDe').value, ate: $('mnAte').value, titulo: $('mnTitulo').value, fonte: $('mnFonte').value, prod: prod(), mun: $('mnMun').value, nv: [3, 2, 1].filter(function (n) { return $('mnN' + n).checked; }) })); } catch (e) { }
  }
  function lembrar() {
    try {
      var o = JSON.parse(localStorage.getItem(MEM) || 'null'); if (!o) return [];
      if (o.de) $('mnDe').value = o.de; if (o.ate) $('mnAte').value = o.ate;
      if (o.titulo) $('mnTitulo').value = o.titulo; if (o.fonte) $('mnFonte').value = o.fonte;
      if (/^(reservatorios|barragens|municipio)$/.test(o.prod || '')) $('mnProd').value = o.prod;
      if (o.mun) $('mnMun').value = o.mun;
      if (Array.isArray(o.nv)) [3, 2, 1].forEach(function (n) { $('mnN' + n).checked = o.nv.indexOf(n) >= 0; });
      return Array.isArray(o.areas) ? o.areas : [];
    } catch (e) { return []; }
  }

  /* ---------------- Tendência da Chuva / arquivo ---------------- */
  function puxar(feats, origem) {
    var ok = (feats || []).filter(function (f) { return f && f.geometry && /Polygon/.test(f.geometry.type) && f.properties && LEVELS.some(function (l) { return l.id === f.properties.level; }); });
    if (!ok.length) { setStatus('Nenhuma área da Tendência encontrada em ' + origem + '.'); return; }
    if (features().length && $('mnPuxarTend').dataset.conf !== '1') {
      $('mnPuxarTend').dataset.conf = '1'; setStatus('Já há áreas no mapa. Clique de novo para SUBSTITUIR pelas da Tendência (Desfazer volta).');
      setTimeout(function () { $('mnPuxarTend').dataset.conf = ''; }, 5000); return;
    }
    $('mnPuxarTend').dataset.conf = '';
    editorAreas.cancelar(); editorAreas.empilhar(); drawnItems.clearLayers();
    var n = 0; ok.forEach(function (f) { n += addFeature(f, f.properties.level).length; });
    aposMudanca(); setStatus(n + ' áreas da ' + origem + '. Clique numa área para editar; Ctrl+Z desfaz.');
  }

  /* ---------------- tela ---------------- */
  function carregarLibs() {
    if (libs) return libs;
    function css(h) { return new Promise(function (ok) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; l.onload = ok; l.onerror = ok; document.head.appendChild(l); }); }
    function js(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('não carregou ' + src)); }; document.head.appendChild(s); }); }
    var L0 = BASE + 'assets/lib/';
    libs = Promise.all([css(L0 + 'leaflet-1.9.4/leaflet.css'), css(L0 + 'leaflet.draw-1.0.4/leaflet.draw.css')])
      .then(function () { return window.L ? null : js(L0 + 'leaflet-1.9.4/leaflet.js'); })
      .then(function () { return window.L && window.L.Draw ? null : js(L0 + 'leaflet.draw-1.0.4/leaflet.draw.js'); })
      .then(function () { return window.turf ? null : js(L0 + 'turf-7.4.0/turf.min.js'); })
      .then(function () { return window.BRASIL_ESTADOS ? null : js(BASE + 'chuva/data/brasil_estados.js' + (V ? '?v=' + V : '')).catch(function () { }); })
      .then(function () { return window.Pincel ? null : js(BASE + 'assets/pincel.js' + (V ? '?v=' + V : '')).catch(function () { }); })
      .then(function () { return window.MUNICIPIOS_MG ? null : js(BASE + 'alertas/data/municipios.js' + (V ? '?v=' + V : '')).catch(function () { }); })
      .then(function () { MUNS = window.MUNICIPIOS_MG || null;
        return fetch(BASE + 'reservatorios/barragens/anm.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { ANM = j && Array.isArray(j.barragens) ? j.barragens : null; ANM_DATA = j && j.baixado_em; }).catch(function () { ANM = null; }); });
    return libs;
  }
  function montarMapa() {
    var mgE = ((window.BRASIL_ESTADOS && BRASIL_ESTADOS.features) || []).filter(function (f) { return f.properties.UF === 'MG'; })[0];
    MG_MASK = mgE ? turf.feature(mgE.geometry) : turf.union(turf.featureCollection(API.MESO.features.map(function (f) { return turf.feature(f.geometry); })));
    map = L.map('mnMapa', { zoomControl: true, attributionControl: false, minZoom: 5, maxZoom: 12, zoomSnap: 0.25 });
    drawnItems = new L.FeatureGroup().addTo(map);
    if (window.BRASIL_ESTADOS) L.geoJSON(BRASIL_ESTADOS, { interactive: false, style: function (f) { return { color: '#000', weight: f.properties.UF === 'MG' ? 1.2 : 0.8, fillColor: '#fff', fillOpacity: f.properties.UF === 'MG' ? 0 : 1 }; } }).addTo(map);
    var meso = L.geoJSON(API.MESO, { interactive: false, style: { color: '#454545', weight: 1.15, fillOpacity: 0 } }).addTo(map);
    map.fitBounds(meso.getBounds(), { padding: [12, 12] });
    var css = document.createElement('style');
    css.textContent = '.leaflet-tooltip.lm-cidade{background:transparent;border:0;box-shadow:none;padding:0;color:#092b6a;font:700 12px Arial,"Liberation Sans",Helvetica,sans-serif;text-shadow:1px 1px 0 #fff,-1px -1px 0 #fff,1px -1px 0 #fff,-1px 1px 0 #fff,0 1px 0 #fff,0 -1px 0 #fff}.leaflet-tooltip.lm-cidade:before{display:none}' +
      '.leaflet-tooltip.mn-sig{background:transparent;border:0;box-shadow:none;padding:0;color:#1f2328;font:700 12px Arial,"Liberation Sans",Helvetica,sans-serif;text-shadow:1px 1px 0 #fff,-1px -1px 0 #fff,1px -1px 0 #fff,-1px 1px 0 #fff,0 1px 0 #fff,0 -1px 0 #fff}.leaflet-tooltip.mn-sig:before{display:none}' +
      '.mn-leg{background:rgba(255,255,255,.94);border:1px solid #9fb6d6;border-radius:8px;padding:7px 9px;font:12px Arial,Helvetica,sans-serif;color:#0f2a4a;box-shadow:0 1px 6px rgba(0,0,0,.15);line-height:1.5}' +
      '.mn-leg b{display:block;margin-bottom:3px}.mn-leg i{display:inline-block;width:14px;height:11px;border:1px solid rgba(0,0,0,.25);border-radius:2px;margin-right:6px;vertical-align:-1px}';
    document.head.appendChild(css);
    map.createPane('lmCidades').style.zIndex = 450; map.createPane('mnRes').style.zIndex = 460;
    API.cidadesPadrao().forEach(function (c) {
      L.circleMarker([c[2], c[1]], { pane: 'lmCidades', interactive: false, radius: 1.9, color: '#1f2328', weight: 0.9, fillColor: '#fff', fillOpacity: 1 })
        .bindTooltip(c[0], { permanent: true, direction: 'bottom', offset: [0, 1], className: 'lm-cidade' }).addTo(map);
    });
    pontosLayer = L.layerGroup().addTo(map);
    var leg = L.control({ position: 'bottomleft' });
    leg.onAdd = function () { var d = L.DomUtil.create('div', 'mn-leg'); d.innerHTML = '<b>Faixas</b>' + LEVELS.slice().reverse().map(function (l) { return '<div><i style="background:' + l.fill + ';opacity:' + (0.35 + l.opacity * 0.65) + '"></i>' + l.label + '</div>'; }).join('') + '<div><i style="background:' + SEM_PREV.fill + '"></i>' + SEM_PREV.label + '</div>'; return d; };
    leg.addTo(map);
    editorAreas = criarEditorAreas({
      map: map, grupo: drawnItems,
      niveis: function () { return LEVELS; },
      nivelDe: function (l) { return l._level; },
      original: function (l) { return l._orig || Object.assign(l.toGeoJSON(), { properties: { level: l._level } }); },
      estilo: function (id) { return styleFor(levelById(id)); },
      adicionar: function (f, id) { return addFeature(f, id); },
      aposMudanca: aposMudanca, reordenar: refreshZ, status: setStatus,
      controleDesenho: function () { return drawControl; },
      desenhoAtivo: function () { return !!(drawControl && drawControl.enabled && drawControl.enabled()); }
    });
    map.on(L.Draw.Event.CREATED, function (e) {
      var f = e.layer.toGeoJSON(); editorAreas.empilhar(); var n = addFeature(f, selected.id); aposMudanca();
      setStatus(n.length ? 'Área criada (' + selected.label + '). Clique nela para editar; Ctrl+Z desfaz.' : 'O desenho ficou fora de Minas Gerais e não foi adicionado.');
    });
    if (window.Pincel) window.Pincel.ligar({ map: map, botaoDesenho: 'mnDraw', estilo: function () { return styleFor(selected); }, nivel: function () { return selected.label; }, status: setStatus,
      antes: function () { if (drawControl && drawControl.enabled && drawControl.enabled()) drawControl.disable(); if (editorAreas.emEdicao()) editorAreas.cancelar(); } });
    if (MUNS) $('mnMunLista').innerHTML = MUNS.features.map(function (f) { return '<option value="' + esc(titulo1(f.properties.nome)) + '">'; }).join('');
    lembrar().forEach(function (f) { if (f && f.properties) addFeature(f, f.properties.level); });
    pontosEditor();
    refreshZ();
  }
  // o que aparece no mapa de trabalho conforme o produto
  function pontosEditor() {
    if (!map || !pontosLayer) return;
    pontosLayer.clearLayers(); if (munLayer) { map.removeLayer(munLayer); munLayer = null; }
    var P = prod();
    $('mnBarrBox').hidden = P !== 'barragens'; $('mnMunBox').hidden = P !== 'municipio';
    $('mnReservLbl').textContent = P === 'barragens' ? 'Nomes das barragens' : 'Reservatórios (siglas)';
    $('mnReservLbl').parentElement.hidden = P === 'municipio';
    if (P === 'reservatorios') API.RESERVOIRS.forEach(function (r) {   // como nos mapas da ferramenta: ponto vermelho e a sigla ao lado
      var lado = API.LADO_RES[r[1]], dir = lado === 'esquerda' ? 'left' : lado === 'acima' ? 'top' : 'right';
      L.circleMarker([r[3], r[2]], { pane: 'mnRes', interactive: false, radius: 3.6, color: '#fff', weight: 1, fillColor: '#e60000', fillOpacity: 1 })
        .bindTooltip(r[1], { permanent: true, direction: dir, offset: dir === 'left' ? [-4, 0] : dir === 'top' ? [0, -3] : [4, 0], className: 'mn-sig' }).addTo(pontosLayer);
    });
    if (P === 'barragens') {
      var bs = barragensSel();
      bs.forEach(function (b) {
        L.marker([b.lat, b.lon], { pane: 'mnRes', interactive: false, icon: L.divIcon({ className: '', iconSize: [14, 14], iconAnchor: [7, 7],
          html: '<div style="width:10px;height:10px;margin:2px;transform:rotate(45deg);background:' + COR_NIVEL[b.nivel] + ';border:1.2px solid #1a1a1a"></div>' }) })
          .bindTooltip(titulo1(b.nome.replace(/^barragem\s+/i, '')) + ' · N' + b.nivel, { permanent: true, direction: 'right', offset: [6, 0], className: 'mn-sig' }).addTo(pontosLayer);
      });
      $('mnBarrInfo').textContent = ANM ? bs.length + ' barragens nos níveis marcados (ANM/SIGBM' + (ANM_DATA ? ', arquivo de ' + String(ANM_DATA).slice(8, 10) + '/' + String(ANM_DATA).slice(5, 7) : '') + ').' : 'Lista da ANM indisponível.';
    }
    if (P === 'municipio') {
      var m = munSel();
      $('mnMunInfo').textContent = m ? '' : 'Digite o nome de um município de Minas Gerais.';
      if (m) { munLayer = L.geoJSON(m.geometry, { interactive: false, style: { color: '#c0392b', weight: 2.5, fillOpacity: 0, dashArray: null } }).addTo(map); munLayer.bringToFront(); }
    }
  }
  function niveis() {
    $('mnNiveis').innerHTML = LEVELS.map(function (l) {
      return '<button type="button" class="level' + (l.id === selected.id ? ' active' : '') + '" data-id="' + l.id + '"><span class="swatch" style="background:' + l.fill + '"></span>' + esc(l.label) + '</button>';
    }).join('');
  }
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
      '#manual .mnGrid{display:grid;grid-template-columns:minmax(300px,360px) 1fr;gap:16px;align-items:start}@media(max-width:1000px){#manual .mnGrid{grid-template-columns:1fr}}' +
      // o mapa vira um contexto de empilhamento próprio: as camadas do Leaflet (z-index 400+) não passam por cima do cabeçalho fixo
      '#manual #mnMapa{position:relative;z-index:0;isolation:isolate;overflow:hidden;height:clamp(540px,calc(100vh - 250px),820px);border:1px solid var(--line);border-radius:10px;background:#fff}' +
      '#manual .mnSide{position:sticky;top:132px;max-height:calc(100vh - 146px);overflow:auto}@media(max-width:1000px){#manual .mnSide{position:static;max-height:none}}' +
      '#manual .mnBarra{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:0 0 10px}#manual .mnBarra .prevTitle{margin:0}' +
      '#manual .mnAcoes{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}#manual .mnAcoes button{padding:8px 14px}' +
      '#manual .levels{display:flex;flex-wrap:wrap;gap:6px}#manual .level{display:inline-flex;align-items:center;gap:7px;background:#fff;border:1px solid var(--line);color:#25354a;font-size:12.5px;font-weight:700;padding:6px 10px;border-radius:999px;cursor:pointer;white-space:nowrap}' +
      '#manual .level:hover{background:#f3f8fd}#manual #mnStatus{margin:8px 0 0;min-height:18px}' +
      '#manual .mnRes>.card{margin:0}#manual .mnRes{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:14px;margin-top:14px;align-items:start}@media(max-width:1200px){#manual .mnRes{grid-template-columns:1fr}}' +
      '#manual .level.active{border-color:var(--accent);box-shadow:inset 0 0 0 2px var(--accent);background:#f3f8fd}#manual .swatch{width:22px;height:14px;border-radius:3px;border:1px solid rgba(0,0,0,.25);flex:none}' +
      '#manual .row2{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}#manual h3{font-size:13px;margin:16px 0 6px;color:var(--text,#092b6a)}' +
      '#manual .mnAviso{border-left:3px solid #e0a100;background:rgba(224,161,0,.08);padding:7px 10px;border-radius:4px;font-size:12px;margin:8px 0}' +
      '#manual label.mnArq{display:inline-flex;align-items:center;cursor:pointer;margin:0;border:1px solid var(--line);border-radius:9px;padding:8px 12px;font-size:12.5px;font-weight:700;background:#fff;color:#25354a}' +
      '#manual .lmPrev img{width:100%;border:1px solid var(--line);border-radius:8px}#manual .datas{display:grid;grid-template-columns:1fr 1fr;gap:8px}#manual .datas label{margin-top:4px}' +
      '#manual .niv{display:flex;gap:14px;margin:6px 0 2px}#manual .niv .check{margin:2px 0}' +
      '#manual [hidden]{display:none!important}';
    document.head.appendChild(st);
    var sec = document.createElement('section'); sec.id = 'manual'; sec.className = 'panel';
    sec.innerHTML =
      '<div class="mnGrid"><aside class="card mnSide">' +
      '<h2>Desenho manual <span class="small">(teste)</span></h2>' +
      '<div class="mnAviso"><b>EM TESTE.</b> Desenhe as áreas de chuva como na Tendência da ferramenta Chuva. Sai o mapa com os reservatórios e a tabela da faixa em cada um.</div>' +
      '<h3>1 · Produto e período</h3>' +
      '<label for="mnProd">Produto</label><select id="mnProd"><option value="reservatorios">Reservatórios</option><option value="barragens">Barragens (lista da ANM)</option><option value="municipio">Município (ex.: Brumadinho)</option></select>' +
      '<div id="mnBarrBox" hidden><div class="niv"><label class="check"><input type="checkbox" id="mnN3" checked> N3</label><label class="check"><input type="checkbox" id="mnN2" checked> N2</label><label class="check"><input type="checkbox" id="mnN1"> N1</label></div><div id="mnBarrInfo" class="small"></div></div>' +
      '<div id="mnMunBox" hidden><label for="mnMun">Município</label><input type="text" id="mnMun" list="mnMunLista" value="Brumadinho" autocomplete="off"><datalist id="mnMunLista"></datalist><div id="mnMunInfo" class="small"></div></div>' +
      '<div class="datas"><div><label for="mnDe">De (09h)</label><input type="date" id="mnDe"></div><div><label for="mnAte">Até o dia</label><input type="date" id="mnAte"></div></div>' +
      '<h3>2 · Começar da Tendência (opcional)</h3>' +
      '<div class="row2"><button type="button" id="mnPuxarTend">Puxar da Tendência (Chuva)</button><label class="mnArq" title="GeoJSON com as áreas (propriedade level: nao_significativa, baixo, medio, alto, muitoalto)">Abrir arquivo…<input type="file" id="mnArq" accept=".geojson,.json,application/geo+json,application/json" hidden></label></div>' +
      '<div class="small">Traz as áreas salvas na aba Tendência da ferramenta Chuva (“Salvar neste navegador”, no mesmo navegador).</div>' +
      '<h3>3 · Mapa</h3>' +
      '<label for="mnTitulo">Título (vazio = automático)</label><input type="text" id="mnTitulo" placeholder="Total Previsto de Precipitação - dd/mm a dd/mm/aaaa">' +
      '<label for="mnFonte">Fonte (vai nos créditos do mapa)</label><input type="text" id="mnFonte" value="Análise do meteorologista" placeholder="ex.: GFS e ECMWF (rodada 00Z), análise do meteorologista">' +
      '<label class="check"><input type="checkbox" id="mnCidades" checked> Cidades de referência</label>' +
      '<label class="check"><input type="checkbox" id="mnReserv" checked> <span id="mnReservLbl">Reservatórios (siglas)</span></label>' +
      '<div class="row2" style="margin-top:8px"><button type="button" id="mnPng" class="primary" disabled>Baixar PNG</button><button type="button" id="mnCsv" disabled>Baixar CSV</button></div>' +
      '<div id="mnResumo" class="small"></div>' +
      '</aside><div>' +
      '<div class="card"><div class="mnBarra"><div class="prevTitle">Área de trabalho</div>' +
      '<div class="mnAcoes"><button type="button" id="mnDraw" class="primary">Desenhar área</button><button type="button" id="mnLimpar" class="ghost">Limpar tudo</button></div></div>' +
      '<div class="mnBarra"><span class="small"><b>Faixa do próximo polígono:</b></span><div id="mnNiveis" class="levels"></div></div>' +
      '<div id="mnMapa"></div>' +
      '<div id="mnStatus" class="status small">Abra para começar.</div>' +
      '<div class="small">Escolha a faixa, clique em “Desenhar área” (ou use o Pincel) e feche no 1º ponto. Clique numa área para editar, mover, trocar a faixa ou excluir. Em sobreposição, a faixa maior prevalece.</div></div>' +
      '<div class="mnRes"><div class="card"><div class="prevTitle">Mapa final</div><div id="mnPrevia" class="lmPrev"></div></div>' +
      '<div class="card tableCard"><div class="prevTitle">Tabela</div><div class="scroll"><table><thead id="mnCab"></thead><tbody id="mnTabela"></tbody></table></div>' +
      '<div class="small" style="margin-top:6px">Reservatórios e barragens: faixa da maior área sobre o ponto (na divisa, fora do contorno de Minas, a maior faixa a até 20 km). Município: maior faixa que toca o município e a faixa que cobre a maior parte dele.</div></div></div>' +
      '</div></div>';
    main.appendChild(sec);
    niveis();
    $('mnNiveis').addEventListener('click', function (e) { var b = e.target.closest('[data-id]'); if (b) { selected = levelById(b.dataset.id); niveis(); setStatus('Próxima área: ' + selected.label + '.'); } });
    $('mnDraw').addEventListener('click', function () {
      if (!map) return;
      if (editorAreas.emEdicao()) editorAreas.cancelar();
      drawControl = new L.Draw.Polygon(map, { allowIntersection: false, showArea: false, shapeOptions: styleFor(selected) }); drawControl.enable();
      setStatus('Desenhando ' + selected.label + '…');
    });
    $('mnLimpar').addEventListener('click', function () {
      if (!features().length) return;
      if ($('mnLimpar').dataset.conf !== '1') { $('mnLimpar').dataset.conf = '1'; $('mnLimpar').textContent = 'Clique de novo para apagar tudo'; setTimeout(function () { $('mnLimpar').dataset.conf = ''; $('mnLimpar').textContent = 'Limpar tudo'; }, 3500); return; }
      $('mnLimpar').dataset.conf = ''; $('mnLimpar').textContent = 'Limpar tudo';
      editorAreas.cancelar(); editorAreas.empilhar(); drawnItems.clearLayers(); aposMudanca(); setStatus('Áreas apagadas (Ctrl+Z desfaz).');
    });
    $('mnPuxarTend').addEventListener('click', function () {
      if (!map) return;
      var arr = null; try { arr = JSON.parse(localStorage.getItem('simge-chuva-tend-v02-tendencia') || 'null'); } catch (e) { }
      if (!arr || !arr.length) { setStatus('Não há Tendência guardada neste navegador. Na ferramenta Chuva, aba Tendência, clique em “Salvar neste navegador” (mesmo navegador), ou use “Abrir arquivo…”.'); return; }
      puxar(arr, 'Tendência da ferramenta Chuva');
    });
    $('mnArq').addEventListener('change', function (e) {
      var f = e.target.files[0]; e.target.value = ''; if (!f || !map) return;
      if (f.size > 8 * 1024 * 1024) { setStatus('Arquivo grande demais (máx. 8 MB).'); return; }
      f.text().then(function (t) { var j = JSON.parse(t); puxar(j.type === 'FeatureCollection' ? j.features : Array.isArray(j) ? j : [j], 'arquivo ' + f.name); })
        .catch(function (err) { setStatus('Arquivo inválido: ' + err.message); });
    });
    $('mnProd').addEventListener('change', function () { pontosEditor(); guardar(); agendar(); });
    ['mnN3', 'mnN2', 'mnN1'].forEach(function (id) { $(id).addEventListener('change', function () { pontosEditor(); guardar(); agendar(); }); });
    $('mnMun').addEventListener('input', function () { pontosEditor(); });
    $('mnMun').addEventListener('change', function () { pontosEditor(); var m = munSel(); if (m && map) map.fitBounds(L.geoJSON(m.geometry).getBounds(), { padding: [60, 60], maxZoom: 10 }); });
    ['mnDe', 'mnAte', 'mnTitulo', 'mnFonte', 'mnMun', 'mnCidades', 'mnReserv'].forEach(function (id) { ['input', 'change'].forEach(function (ev) { $(id).addEventListener(ev, function () { guardar(); agendar(); }); }); });
    $('mnPng').addEventListener('click', png);
    $('mnCsv').addEventListener('click', csv);
  }
  function abrir() {
    // período padrão: a Week 1 dos dados carregados no topo; sem dados (ou datas antigas), de hoje a 7 dias
    var hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    if (!$('mnDe').value || $('mnDe').value < hoje) {
      var d = API.datas('wk1Start') || API.datas('resStart'), a = API.datas('wk1End') || API.datas('resEnd');
      if (!d || d < hoje) { d = hoje; var f = new Date(hoje + 'T12:00:00Z'); f.setUTCDate(f.getUTCDate() + 6); a = f.toISOString().slice(0, 10); }
      $('mnDe').value = d; $('mnAte').value = a;
    }
    if (map) { setTimeout(function () { map.invalidateSize(); }, 50); aberto = true; agendar(); return; }
    setStatus('Carregando a área de trabalho…');
    carregarLibs().then(function () {
      montarMapa(); aberto = true; setTimeout(function () { map.invalidateSize(); }, 60);
      var n = features().length;
      setStatus(n ? n + ' áreas recuperadas deste navegador. Clique numa área para editar.' : 'Escolha a faixa e clique em “Desenhar área” (ou use o Pincel). Feche clicando no 1º ponto.');
      gerar();
    }).catch(function (e) { setStatus('Não foi possível carregar o editor de mapas: ' + e.message); });
  }
  window.ReservManual = { features: function () { return features(); }, linhas: function () { return linhas(); }, opMapa: function () { return opMapa(); }, puxar: function (f, o) { puxar(f, o); } };   // conferência no console
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarAba); else montarAba();
})();

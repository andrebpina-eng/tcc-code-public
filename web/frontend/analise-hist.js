// Análise Histórica — gráficos independentes, zoom temporal e calendário embutido.
// Estatísticas são calculadas em /api/analise sobre as leituras originais.
// /api/analise/serie retorna somente a série agregada e os extremos da janela visível.
const API=(window.TCC_API_URL||"").replace(/\/$/,"");
const el=id=>document.getElementById(id);
const form=el("filtros"),info=el("estado-analise"),aviso=el("erro-filtros");
const resumoArea=el("resumos"),extraArea=el("resumos-extra"),periodo=el("periodo-atual"),nota=el("nota-analise");
const legendas=el("legenda-global");
const CAMPOS=[
 {key:"potencia",nome:"Potência",unidade:"W"},
 {key:"tensao",nome:"Tensão",unidade:"V"},
 {key:"corrente",nome:"Corrente",unidade:"A"},
 {key:"temperatura",nome:"Temperatura",unidade:"°C"}
];
const CORES={"modulo-1":"#5ac9ff","modulo-2":"#ffbc74"};
const NOMES={"modulo-1":"Módulo 1","modulo-2":"Módulo 2"};
const FUSO=3*3600000;
const ESTADOS=new Map(CAMPOS.map(c=>[c.key,{
 inicio:0,fim:0,nivel:0,serie:null,drag:null,token:0,hover:null,temporizador:null
}]));
let analise=null,geracao=0;

// Reaproveita janelas consultadas e compartilha GETs simultâneos dos quatro gráficos.
const CACHE_MAX=60, CACHE_HISTORICO_MS=300000, CACHE_RECENTE_MS=10000;
const cacheHistorico=new Map(), consultasPendentes=new Map();
const chaveHistorica=(rota,inicio,fim,modulos,modo="completo")=>
 [rota,modo,inicio,fim,[...modulos].sort().join(",")].join("|");
function guardarHistorico(chave,dados,fim){
 cacheHistorico.delete(chave);
 cacheHistorico.set(chave,{dados,expira:Date.now()+(fim<Date.now()-60000?CACHE_HISTORICO_MS:CACHE_RECENTE_MS)});
 while(cacheHistorico.size>CACHE_MAX)cacheHistorico.delete(cacheHistorico.keys().next().value);
}
async function buscarHistorico(rota,inicio,fim,modulos,modo="completo"){
 const chave=chaveHistorica(rota,inicio,fim,modulos,modo);
 const entrada=cacheHistorico.get(chave);
 if(entrada&&entrada.expira>Date.now()){
  cacheHistorico.delete(chave);cacheHistorico.set(chave,entrada);
  return entrada.dados;
 }
 if(entrada)cacheHistorico.delete(chave);
 if(consultasPendentes.has(chave))return consultasPendentes.get(chave);
 const tarefa=(async()=>{
  const url=new URL(API+rota);
  url.searchParams.set("inicioMs",String(inicio));
  url.searchParams.set("fimMs",String(fim));
  url.searchParams.set("modulos",modulos.join(","));
  url.searchParams.set("modo",modo);
  url.searchParams.set("fonte","lea");
  const res=await TCCAuth.apiFetch(url);
  const dados=await res.json();
  if(!res.ok)throw Error(dados.erro||"HTTP "+res.status);
  guardarHistorico(chave,dados,fim);
  return dados;
 })();
 consultasPendentes.set(chave,tarefa);
 try{return await tarefa}
 finally{consultasPendentes.delete(chave)}
}
let mesCalendario=null,primeiraDataClicada=null;

function num(valor,casas=2){
 return valor===null||valor===undefined||!Number.isFinite(Number(valor))?"—":
  Number(valor).toLocaleString("pt-BR",{minimumFractionDigits:casas,maximumFractionDigits:casas});
}
function dataHora(ms){
 const s=new Date(ms-FUSO).toISOString();
 return s.slice(8,10)+"/"+s.slice(5,7)+"/"+s.slice(0,4)+" "+s.slice(11,16);
}
function diaLocal(ms){return new Date(ms-FUSO).toISOString().slice(0,10)}
function diaMes(ms){const s=diaLocal(ms);return s.slice(8,10)+"/"+s.slice(5,7)}
function parseDia(data){
 const ms=Date.parse(data+"T00:00:00-03:00");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(data)||!Number.isFinite(ms)||diaLocal(ms)!==data)
  throw Error("Informe datas válidas.");
 return ms;
}
function modoSelecionado(){
 return el("modo-geracao").checked?"geracao":"completo";
}
function selecao(){
 const d1=el("data-inicial").value,d2=el("data-final").value;
 if(!d1||!d2)throw Error("Selecione a data inicial e a data final.");
 const modo=form.elements.precisao.value==="horas";
 const h1=modo?el("hora-inicial").value:"00:00";
 const h2=modo?el("hora-final").value:"00:00";
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(h1)||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(h2))throw Error("Informe horários válidos.");
 parseDia(d1);parseDia(d2);
 if(d1<"2026-01-01"||d1>"2026-06-30"||d2<"2026-01-01"||d2>"2026-06-30")
  throw Error("Selecione datas entre 01/01/2026 e 30/06/2026.");
 const inicio=Date.parse(d1+"T"+h1+":00-03:00");
 const fim=Date.parse(d2+"T"+h2+":00-03:00")+(modo?60000:86400000);
 if(fim<=inicio)throw Error("O fim deve ser posterior ao início.");
 if(fim-inicio>31*86400000+60000)throw Error("O intervalo máximo é de 31 dias.");
 const escolha=form.elements.modulo.value;
 if(!["modulo-1","modulo-2","ambos"].includes(escolha))
  throw Error("Selecione um módulo ou Ambos.");
 const modulos=escolha==="ambos"?["modulo-1","modulo-2"]:[escolha];
 return {inicioMs:inicio,fimMs:fim,modulos,modo:modoSelecionado()};
}
function exibirPeriodo(){
 try{
  const {inicioMs,fimMs}=selecao();
  periodo.textContent="Período: "+dataHora(inicioMs)+" até "+dataHora(fimMs-60000)+" (UTC−3)";
 }catch{periodo.textContent="Selecione um período válido para analisar."}
}
function mostrarErro(msg){aviso.hidden=!msg;aviso.textContent=msg||""}
function atualizarModo(){
 const usaHora=form.elements.precisao.value==="horas";
 for(const item of document.querySelectorAll(".campo-hora-exata"))item.hidden=!usaHora;
 exibirPeriodo();
}
form.querySelectorAll("input").forEach(input=>input.addEventListener("change",atualizarModo));

function definirMes(data){
 const [ano,mes]=data.split("-").map(Number);
 mesCalendario=new Date(Date.UTC(ano,mes-1,1));
}
function renderizarCalendario(){
 if(!mesCalendario)return;
 if(mesCalendario.getUTCFullYear()!==2026||mesCalendario.getUTCMonth()<0||mesCalendario.getUTCMonth()>5)
  definirMes("2026-01-01");
 const ano=mesCalendario.getUTCFullYear(),mes=mesCalendario.getUTCMonth();
 el("cal-titulo").textContent=new Intl.DateTimeFormat("pt-BR",{
  month:"long",year:"numeric",timeZone:"UTC"
 }).format(mesCalendario);
 el("cal-anterior").disabled=ano===2026&&mes===0;
 el("cal-proximo").disabled=ano===2026&&mes===5;
 const grid=el("cal-dias");grid.replaceChildren();
 const offset=new Date(Date.UTC(ano,mes,1)).getUTCDay();
 const ultimo=new Date(Date.UTC(ano,mes+1,0)).getUTCDate();
 const inicio=el("data-inicial").value,fim=el("data-final").value;
 for(let k=0;k<offset;k++){
  const vazio=document.createElement("span");vazio.className="cal-dia fora-mes";
  vazio.setAttribute("aria-hidden","true");grid.append(vazio);
 }
 for(let dia=1;dia<=ultimo;dia++){
  const data=ano+"-"+String(mes+1).padStart(2,"0")+"-"+String(dia).padStart(2,"0");
  const botao=document.createElement("button");botao.type="button";
  botao.className="cal-dia";botao.textContent=String(dia);
  botao.setAttribute("aria-label",data.split("-").reverse().join("/"));
  if(data<"2026-01-01"||data>"2026-06-30")botao.disabled=true;
  if(inicio&&fim&&data>=inicio&&data<=fim)botao.classList.add("dentro-periodo");
  if(data===inicio||data===fim)botao.classList.add("extremo-periodo");
  if(data===primeiraDataClicada)botao.classList.add("extremo-periodo");
  botao.addEventListener("click",()=>escolherDataCalendario(data));
  grid.append(botao);
 }
}
function escolherDataCalendario(data){
 if(!primeiraDataClicada){
  primeiraDataClicada=data;
  el("cal-orientacao").textContent="Início: "+data.split("-").reverse().join("/")+
   ". Agora escolha a data final (até 31 dias).";
  renderizarCalendario();
  return;
 }
 const a=primeiraDataClicada<=data?primeiraDataClicada:data;
 const b=primeiraDataClicada<=data?data:primeiraDataClicada;
 primeiraDataClicada=null;
 el("data-inicial").value=a;el("data-final").value=b;
 atualizarModo();renderizarCalendario();
 el("cal-orientacao").textContent="Período alterado. Atualizando a análise...";
 analisar();
}
for(const [nome,sentido] of [["cal-anterior",-1],["cal-proximo",1]]){
 el(nome).addEventListener("click",()=>{
  if(!mesCalendario)return;
  const prox=new Date(Date.UTC(mesCalendario.getUTCFullYear(),
    mesCalendario.getUTCMonth()+sentido,1));
  if(prox.getUTCFullYear()!==2026||prox.getUTCMonth()<0||prox.getUTCMonth()>5)return;
  mesCalendario=prox;
  renderizarCalendario();
 });
}

function estatistica(rotulo,valor){
 const card=el("estatistica-template").content.firstElementChild.cloneNode(true);
 card.querySelector(".estatistica-label").textContent=rotulo;
 card.querySelector(".estatistica-valor").textContent=valor;
 return card;
}
function preencherResumo(dados){
 resumoArea.replaceChildren();extraArea.replaceChildren();
 for(const p of dados.modulos){
  const bloco=document.createElement("section");bloco.className="resumo-modulo";
  const titulo=document.createElement("h3");titulo.textContent=NOMES[p.moduloId];bloco.append(titulo);
  const grade=document.createElement("div");grade.className="resumo-grade";
  for(const c of CAMPOS){
   const col=document.createElement("div");col.className="resumo-coluna";
   const h=document.createElement("h4");h.textContent=c.nome+" ("+c.unidade+")";col.append(h);
   const s=p.estatisticas[c.key];
   col.append(
    estatistica("Máxima",num(s.maximo)+" "+c.unidade),
    estatistica("Média",num(s.media)+" "+c.unidade),
    estatistica("Mínima",num(s.minimo)+" "+c.unidade)
   );
   grade.append(col);
  }
  bloco.append(grade);
  const extras=document.createElement("div");extras.className="resumo-adicionais";
  const itens=[
   ["Energia gerada",p.energiaWh>=1000?num(p.energiaWh/1000,3)+" kWh":num(p.energiaWh)+" Wh"],
   ["Quantidade de medições",Number(p.quantidade).toLocaleString("pt-BR")],
   [dados.modo==="geracao"?"Tempo com geração válida":"Cobertura temporal",
    num(p.coberturaPercentual,1)+" %"]
  ];
  for(const [label,valor] of itens){
   const card=document.createElement("div"),l=document.createElement("span"),v=document.createElement("strong");
   l.textContent=label;v.textContent=valor;card.append(l,v);extras.append(card);
  }
  const rodape=document.createElement("div");rodape.className="resumo-rodape";
  const subtitulo=document.createElement("h4");
  subtitulo.textContent=NOMES[p.moduloId]+" • Energia e cobertura";
  rodape.append(subtitulo,extras);
  extraArea.append(rodape);resumoArea.append(bloco);
 }
 if(!dados.modulos.some(p=>p.quantidade)){
  const p=document.createElement("p");p.className="mensagem-vazia";
  p.textContent="Nenhuma medição encontrada nesse intervalo.";resumoArea.append(p);
 }
}
function preencherLegenda(dados){
 legendas.replaceChildren();
 for(const p of dados.modulos){
  const item=document.createElement("span");item.className="item-legenda";
  const cor=document.createElement("span");cor.className="cor-legenda";cor.style.backgroundColor=CORES[p.moduloId];
  const texto=document.createElement("span");texto.textContent=NOMES[p.moduloId];
  item.append(cor,texto);legendas.append(item);
 }
 const ajuda=document.createElement("span");ajuda.className="item-legenda";
 ajuda.textContent="Linhas: média por faixa temporal • ▲ Máxima original • ● Mínima original";
 legendas.append(ajuda);
}

function limites(chave){
 const st=ESTADOS.get(chave),s=st.serie;
 const valores=[];
 if(s)for(const p of s.modulos){
  for(const pt of p.pontos)if(Number.isFinite(Number(pt[chave])))valores.push(pt[chave]);
  const ext=p.extremos?.[chave];
  if(ext)for(const tipo of ["minimo","maximo"])if(ext[tipo]?.valor!=null)valores.push(ext[tipo].valor);
 }
 const minR=valores.length?Math.min(...valores):0;
 const maxR=valores.length?Math.max(...valores):1;
 const min=chave==="temperatura"&&minR>5?Math.floor((minR-4)/5)*5:Math.min(0,minR);
 const max=Math.max(min+5,maxR+Math.max(1,(maxR-min)*0.1));
 return {min,max};
}
function geometria(canvas){const box=canvas.getBoundingClientRect();
 return {w:Math.max(270,box.width||550),h:Math.max(240,box.height||310),
 l:57,r:Math.max(270,box.width||550)-18,t:18,b:Math.max(240,box.height||310)-39};
}
function projecao(chave){
 const canvas=el("chart-"+chave),g=geometria(canvas),st=ESTADOS.get(chave);
 const lim=limites(chave);
 return {...g,lim,x:ms=>g.l+(ms-st.inicio)/(st.fim-st.inicio)*(g.r-g.l),
 y:val=>g.b-(val-lim.min)/(lim.max-lim.min)*(g.b-g.t)};
}
function renderizarGrafico(chave){
 const st=ESTADOS.get(chave),canvas=el("chart-"+chave),g=projecao(chave);
 const dpi=Math.min(window.devicePixelRatio||1,2.5);
 const largura=Math.round(g.w*dpi),altura=Math.round(g.h*dpi);
 if(canvas.width!==largura||canvas.height!==altura){canvas.width=largura;canvas.height=altura}
 const ctx=canvas.getContext("2d");
 ctx.setTransform(dpi,0,0,dpi,0,0);ctx.clearRect(0,0,g.w,g.h);
 if(!analise)return;
 ctx.font="12px system-ui, sans-serif";ctx.textBaseline="middle";
 for(let i=0;i<=4;i++){
  const y=g.t+(g.b-g.t)*i/4;
  ctx.beginPath();ctx.strokeStyle="#35526f";ctx.lineWidth=1;
  ctx.moveTo(g.l,y);ctx.lineTo(g.r,y);ctx.stroke();
  ctx.textAlign="right";ctx.fillStyle="#aec5d9";
  const v=g.lim.max+(g.lim.min-g.lim.max)*i/4;
  ctx.fillText(num(v,g.lim.max-g.lim.min>10?0:1),g.l-9,y);
  const ms=st.inicio+(st.fim-st.inicio)*i/4;
  const duracao=st.fim-st.inicio;
  const legenda=duracao>2*86400000?diaMes(ms):
    duracao>86400000?dataHora(ms).slice(0,5)+" "+dataHora(ms).slice(11):dataHora(ms).slice(11);
  ctx.textAlign="center";ctx.fillText(legenda,g.l+(g.r-g.l)*i/4,g.h-15);
 }
 if(!st.serie)return;
 ctx.save();ctx.beginPath();ctx.rect(g.l,g.t,g.r-g.l,g.b-g.t);ctx.clip();
 for(const p of st.serie.modulos){
  ctx.strokeStyle=CORES[p.moduloId];ctx.lineWidth=2.2;ctx.lineJoin="round";
  ctx.lineCap="round";ctx.beginPath();
  let anterior=null;
  for(const pt of p.pontos){
   const x=g.x(pt.instanteMs),y=g.y(pt[chave]);
   if(anterior===null||pt.instanteMs-anterior>st.serie.intervaloGraficoMs*2.5)
    ctx.moveTo(x,y);
   else ctx.lineTo(x,y);
   anterior=pt.instanteMs;
  }
  ctx.stroke();
  // Sem "MAX"/"MIN" sobre as curvas: marcações discretas e detalhamento no tooltip.
  const ext=p.extremos?.[chave];
  if(!ext)continue;
  for(const tipo of ["maximo","minimo"]){
   const pt=ext[tipo];
   if(!pt||pt.instanteMs==null||pt.instanteMs<st.inicio||pt.instanteMs>=st.fim)continue;
   const x=g.x(pt.instanteMs),y=g.y(pt.valor);
   ctx.beginPath();ctx.fillStyle=CORES[p.moduloId];ctx.strokeStyle="#122a43";ctx.lineWidth=1.5;
   if(tipo==="maximo"){
    ctx.moveTo(x,y-6);ctx.lineTo(x+6,y+5);ctx.lineTo(x-6,y+5);ctx.closePath();
   }else ctx.arc(x,y,5,0,2*Math.PI);
   ctx.fill();ctx.stroke();
  }
 }
 ctx.restore();
 if(st.hover?.ms!=null){
  const x=g.x(st.hover.ms);
  ctx.save();ctx.setLineDash([4,4]);ctx.strokeStyle="#d1e6f3";ctx.beginPath();
  ctx.moveTo(x,g.t);ctx.lineTo(x,g.b);ctx.stroke();ctx.restore();
 }
}
function janela(chave){
 const st=ESTADOS.get(chave);
 el("zoom-valor-"+chave).textContent=Math.round(analise?(analise.fimMs-analise.inicioMs)/(st.fim-st.inicio):1)+"×";
 el("janela-"+chave).textContent=dataHora(st.inicio)+" — "+dataHora(st.fim-60000)+
  " (UTC−3) • arraste o gráfico para deslocar";
}
function restringirJanela(inicio,span){
 const min=analise.inicioMs,max=analise.fimMs;
 const largura=Math.min(max-min,Math.max(60000,span));
 return {inicio:Math.max(min,Math.min(max-largura,inicio)),fim:Math.max(min,Math.min(max-largura,inicio))+largura};
}
function atualizarZoom(chave,nivel){
 if(!analise)return;
 const st=ESTADOS.get(chave);
 const centro=(st.inicio+st.fim)/2;
 const total=analise.fimMs-analise.inicioMs;
 const vis=restringirJanela(centro-Math.max(60000,total/2**nivel)/2,Math.max(60000,total/2**nivel));
 const novoInicio=Math.round(vis.inicio),novoFim=Math.round(vis.fim);
 if(st.inicio===novoInicio&&st.fim===novoFim&&st.nivel===nivel)return;
 st.inicio=novoInicio;st.fim=novoFim;st.nivel=nivel;st.hover=null;
 janela(chave);renderizarGrafico(chave);
 programarConsulta(chave);
}
function programarConsulta(chave){
 const st=ESTADOS.get(chave);
 // Invalida respostas pendentes antes mesmo de iniciar a próxima consulta.
 st.token++;
 clearTimeout(st.temporizador);
 st.temporizador=setTimeout(()=>consultarJanela(chave),750);
}
async function consultarJanela(chave){
 if(!analise)return;
 const st=ESTADOS.get(chave),id=++st.token,geracaoAtual=geracao;
 const inicio=st.inicio,fim=st.fim;
 const status=el("janela-"+chave);
 status.textContent=dataHora(inicio)+" — "+dataHora(fim-60000)+" • Atualizando resolução...";
 try{
  const data=await buscarHistorico("/api/analise/serie",inicio,fim,
   analise.modulos.map(p=>p.moduloId),analise.modo||"completo");
  if(id!==st.token||geracaoAtual!==geracao)return;
  st.serie=data;
  renderizarGrafico(chave);janela(chave);
 }catch(err){
  if(id===st.token&&geracaoAtual===geracao){
   status.textContent="Erro ao atualizar o zoom: "+err.message;
  }
 }
}
function valorNoTempo(p,chave,ms,largura){
 const pontos=p.pontos||[];
 if(!pontos.length)return null;
 let maisProximo=null,d=Infinity;
 for(const pt of pontos){
  const diff=Math.abs(pt.instanteMs-ms);
  if(diff<d){d=diff;maisProximo=pt}
 }
 if(d>Math.max(600000,largura*1.6))return null;
 return maisProximo;
}
function mostrarComparacao(chave,evt){
 const st=ESTADOS.get(chave);if(!st.serie)return;
 const canvas=el("chart-"+chave),rect=canvas.getBoundingClientRect(),g=projecao(chave);
 const x=evt.clientX-rect.left,y=evt.clientY-rect.top;
 if(x<g.l||x>g.r||y<g.t||y>g.b){
  el("chart-"+chave).parentElement.querySelector(".analise-tooltip").hidden=true;st.hover=null;renderizarGrafico(chave);return;
 }
 let ms=st.inicio+((x-g.l)/(g.r-g.l))*(st.fim-st.inicio);
 // O ponto mais próximo do cursor ancora o comparativo, sem inventar interpolação.
 let candidato=null,distancia=Infinity;
 for(const p of st.serie.modulos)for(const pt of p.pontos){
  const d=Math.abs(g.x(pt.instanteMs)-x);
  if(d<distancia){distancia=d;candidato=pt}
 }
 if(candidato)ms=candidato.instanteMs;
 const linhas=[dataHora(ms)+" (UTC−3)"];
 let mostrou=false;
 for(const p of st.serie.modulos){
  const proximo=valorNoTempo(p,chave,ms,st.serie.intervaloGraficoMs);
  if(proximo){
   linhas.push(NOMES[p.moduloId]+": "+num(proximo[chave])+" "+CAMPOS.find(c=>c.key===chave).unidade+
    " (média da faixa)");
   mostrou=true;
  }else linhas.push(NOMES[p.moduloId]+": sem amostra próxima");
 }
 let extremoPerto=null,distanciaExtremo=Infinity;
 for(const p of st.serie.modulos)for(const tipo of ["maximo","minimo"]){
  const e=p.extremos?.[chave]?.[tipo];if(!e||e.instanteMs==null)continue;
  const d=Math.hypot(g.x(e.instanteMs)-x,(g.y(e.valor)-y)*0.9);
  if(d<distanciaExtremo){distanciaExtremo=d;extremoPerto={p,tipo,e}}
 }
 if(extremoPerto&&distanciaExtremo<=16){
  const {p,tipo,e}=extremoPerto;
  linhas.push((tipo==="maximo"?"▲ Máxima":"● Mínima")+" original — "+NOMES[p.moduloId]+
   ": "+num(e.valor)+" "+CAMPOS.find(c=>c.key===chave).unidade+" em "+dataHora(e.instanteMs));
  ms=e.instanteMs;mostrou=true;
 }
 const tooltip=canvas.parentElement.querySelector(".analise-tooltip");
 if(!mostrou){tooltip.hidden=true;return}
 tooltip.textContent=linhas.join("\n");tooltip.hidden=false;
 tooltip.style.left=Math.max(130,Math.min(g.w-130,g.x(ms)))+"px";
 st.hover={ms};renderizarGrafico(chave);
}
for(const c of CAMPOS){
 const chave=c.key,st=ESTADOS.get(chave),canvas=el("chart-"+chave);
 el("zoom-"+chave).addEventListener("input",evt=>atualizarZoom(chave,Number(evt.target.value)));
 el("zoom-reset-"+chave).addEventListener("click",()=>{
  el("zoom-"+chave).value="0";atualizarZoom(chave,0);
 });
 canvas.addEventListener("pointerdown",evt=>{
  if(!analise||evt.button!==0)return;
  st.drag={x:evt.clientX,inicio:st.inicio,fim:st.fim,movido:false};
  canvas.setPointerCapture?.(evt.pointerId);
 });
 canvas.addEventListener("pointermove",evt=>{
  if(st.drag){
   const dx=evt.clientX-st.drag.x;
   if(Math.abs(dx)>4)st.drag.movido=true;
   if(st.drag.movido){
    const g=projecao(chave),largura=st.drag.fim-st.drag.inicio;
    const deslocamento=-dx/(g.r-g.l)*largura;
    const janelaNova=restringirJanela(st.drag.inicio+deslocamento,largura);
    st.inicio=Math.round(janelaNova.inicio);st.fim=Math.round(janelaNova.fim);
    st.hover=null;
    canvas.classList.add("arrastando");janela(chave);renderizarGrafico(chave);
   }
  }else if(evt.pointerType!=="touch")mostrarComparacao(chave,evt);
 });
 const soltar=evt=>{
  if(!st.drag)return;
  const {movido: mudou,inicio: inicioAnterior,fim: fimAnterior}=st.drag;
  st.drag=null;
  canvas.classList.remove("arrastando");
  if(canvas.hasPointerCapture?.(evt.pointerId))canvas.releasePointerCapture(evt.pointerId);
  if(mudou&&(st.inicio!==inicioAnterior||st.fim!==fimAnterior))programarConsulta(chave);
  else mostrarComparacao(chave,evt);
 };
 canvas.addEventListener("pointerup",soltar);
 canvas.addEventListener("pointercancel",()=>{
  if(st.drag){st.drag=null;canvas.classList.remove("arrastando");programarConsulta(chave)}
 });
 canvas.addEventListener("pointerleave",()=>{
  if(!st.drag){st.hover=null;canvas.parentElement.querySelector(".analise-tooltip").hidden=true;renderizarGrafico(chave)}
 });
 canvas.addEventListener("keydown",evt=>{
  if(!analise)return;
  if(evt.key==="ArrowLeft"||evt.key==="ArrowRight"){
   evt.preventDefault();const sinal=evt.key==="ArrowLeft"?-1:1;
   const tamanho=st.fim-st.inicio;
   const nova=restringirJanela(st.inicio+sinal*tamanho*0.12,tamanho);
   st.inicio=Math.round(nova.inicio);st.fim=Math.round(nova.fim);
   janela(chave);renderizarGrafico(chave);programarConsulta(chave);
  }
  if(evt.key==="Escape"){
   st.hover=null;canvas.parentElement.querySelector(".analise-tooltip").hidden=true;renderizarGrafico(chave);
  }
 });
}
window.addEventListener("resize",()=>{if(analise)for(const c of CAMPOS)renderizarGrafico(c.key)});


// A exportação reutiliza o intervalo efetivamente analisado (não entradas pendentes).
// Salva apenas a última consulta em memória para alternar XLSX/CSV/TXT sem novo GET.
let exportacaoCache=null;
let exportacaoOcupada=false;
function prepararExportacao(dados){
 exportacaoCache=null;
 el("secao-exportacao").hidden=false;
 el("export-estado").textContent="Pronto para exportar o intervalo analisado.";
 el("export-baixar").disabled=false;
}
async function carregarExportacao(dados,resolucao,token){
 const limites={original:86400000,"1min":7*86400000,"5min":31*86400000+60000};
 if(dados.fimMs-dados.inicioMs>limites[resolucao]){
  const aviso=resolucao==="original"?"1 dia":resolucao==="1min"?"7 dias":"31 dias";
  throw Error("Esta resolução aceita até "+aviso+". Escolha um intervalo menor em Configurar análise.");
 }
 const modulos=dados.modulos.map(p=>p.moduloId);
 const chave=[dados.inicioMs,dados.fimMs,dados.modo,modulos.join(","),resolucao].join("|");
 if(exportacaoCache?.chave===chave)return exportacaoCache.dados;
 const agrupado=[];
 let total=0,requisicoes=0;
 for(const moduloId of modulos){
  let proximo={};const pontos=[];
  do{
   if(token!==geracao)throw Error("Análise alterada durante a exportação. Inicie novamente.");
   const url=new URL(API+"/api/exportar");
   url.searchParams.set("inicioMs",String(dados.inicioMs));
   url.searchParams.set("fimMs",String(dados.fimMs));
   url.searchParams.set("moduloId",moduloId);
   url.searchParams.set("modo",dados.modo||"completo");
   url.searchParams.set("fonte","lea");
   url.searchParams.set("resolucao",resolucao);
   if(proximo?.cursorMs!==undefined)url.searchParams.set("cursorMs",String(proximo.cursorMs));
   if(proximo?.cursorId!==undefined)url.searchParams.set("cursorId",String(proximo.cursorId));
   const res=await TCCAuth.apiFetch(url);
   const pag=await res.json();
   if(!res.ok)throw Error(pag.erro||"Erro HTTP "+res.status);
   if(!Array.isArray(pag.pontos)||pag.moduloId!==moduloId)
    throw Error("Resposta inesperada da API de exportação");
   pontos.push(...pag.pontos);
   total+=pag.pontos.length;
   if(total>50000)throw Error("Mais de 50 mil linhas; reduza o período para exportar.");
   proximo=pag.proximo;
   requisicoes++;
   if(requisicoes>150)throw Error("Limite de páginas atingido. Reduza o período.");
   el("export-estado").textContent="Preparando exportação: "+total.toLocaleString("pt-BR")+
     " linhas carregadas ("+requisicoes+" lotes)...";
  }while(proximo);
  agrupado.push({moduloId,pontos});
 }
 if(token!==geracao)throw Error("A análise mudou durante a exportação.");
 exportacaoCache={chave,dados:agrupado};
 return agrupado;
}
async function iniciarExportacao(){
 if(exportacaoOcupada||!analise)return;
 const dados=analise,token=geracao;
 const formato=el("export-formato").value,resolucao=el("export-resolucao").value;
 exportacaoOcupada=true;el("export-baixar").disabled=true;
 try{
  if(!window.TCCExportacao)throw Error("Módulo de geração de arquivos não carregado.");
  const pontos=await carregarExportacao(dados,resolucao,token);
  const total=pontos.reduce((s,p)=>s+p.pontos.length,0);
  if(total===0)throw Error("Não existem medições para exportar neste período.");
  const blob=window.TCCExportacao.gerar(pontos,formato,{
   inicioMs:dados.inicioMs,fimMs:dados.fimMs,modo:dados.modo||"completo",resolucao
  });
  if(token!==geracao)throw Error("A análise mudou durante a exportação.");
  const inicio=diaLocal(dados.inicioMs),fim=diaLocal(dados.fimMs-60000);
  const nome="tcc-medicoes_"+inicio+"_"+fim+"_"+(dados.modo||"completo")+
    "_"+resolucao+"."+formato;
  window.TCCExportacao.baixar(blob,nome);
  el("export-estado").textContent="Arquivo preparado: "+total.toLocaleString("pt-BR")+
    " linhas • "+formato.toUpperCase()+". As leituras originais permanecem no D1.";
 }catch(erro){
  el("export-estado").textContent="Exportação: "+erro.message;
 }finally{
  exportacaoOcupada=false;
  el("export-baixar").disabled=el("secao-exportacao").hidden;
 }
}
el("export-baixar").addEventListener("click",iniciarExportacao);

async function analisar(event){
 event?.preventDefault?.();
 mostrarErro("");
 let filtro;
 try{filtro=selecao()}catch(err){mostrarErro(err.message);return}
 if(!API||API.includes("SEU-WORKER")){mostrarErro("Configure a API no config.js.");return}
 const id=++geracao;
 el("secao-exportacao").hidden=true;
 el("export-baixar").disabled=true;
 info.textContent="Consultando D1...";
 el("executar-analise").disabled=true;
 try{
  const dados=await buscarHistorico("/api/analise",filtro.inicioMs,filtro.fimMs,filtro.modulos,filtro.modo);
  if(id!==geracao)return;
  analise=dados;
  // A consulta inicial já contém a série de 1×; restaurar zoom não precisa do D1.
  guardarHistorico(chaveHistorica("/api/analise/serie",dados.inicioMs,dados.fimMs,
   dados.modulos.map(p=>p.moduloId),dados.modo),dados,dados.fimMs);
  // Estatísticas e gráficos só passam a existir após uma consulta bem-sucedida.
  el("secao-resumo").hidden=false;
  el("secao-evolucao").hidden=false;
  preencherResumo(dados);preencherLegenda(dados);
  definirMes(diaLocal(dados.inicioMs));renderizarCalendario();
  for(const c of CAMPOS){
   const st=ESTADOS.get(c.key);
   clearTimeout(st.temporizador);
   st.token++;
   st.inicio=dados.inicioMs;st.fim=dados.fimMs;
   st.nivel=0;st.serie=dados;st.hover=null;st.drag=null;
   el("zoom-"+c.key).value="0";
   el("chart-"+c.key).parentElement.querySelector(".analise-tooltip").hidden=true;
   janela(c.key);renderizarGrafico(c.key);
  }
  nota.textContent=(dados.modo==="geracao"
   ?"Apenas geração: leituras com potência > 0 W por módulo. Médias, máximas e mínimas excluem a noite. Energia é integrada entre leituras consecutivas com geração, sem atravessar lacunas. A porcentagem representa a parcela do período selecionado com geração válida. "
   :"Período completo: inclui leituras noturnas e demais intervalos sem geração. ")+
   "Curvas: médias de faixas temporais (até 240 pontos por módulo). "+
   "Marcadores ▲/●: extremos das leituras originais na janela visível.";
  info.textContent="Análise concluída";
  prepararExportacao(dados);
  el("cal-orientacao").textContent="Clique em uma data inicial e depois na final para atualizar a análise.";
  exibirPeriodo();
 }catch(err){
  if(id===geracao){info.textContent="Falha na consulta";mostrarErro(err.message)}
 }finally{if(id===geracao)el("executar-analise").disabled=false}
}
// A interface só é liberada depois de validar usuário e sessão no Worker.
TCCAuth.requireAuth();
form.addEventListener("submit",analisar);
for(const radio of document.querySelectorAll('input[name="modo-analise"]')){
 radio.addEventListener("change",()=>{
  if(analise)analisar(); // preserva datas e seleção dos módulos
 });
}
atualizarModo();
// Não iniciar uma consulta automaticamente; o usuário define o intervalo.

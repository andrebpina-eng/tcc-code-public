// Leitura compactada de dados REAIS do LEA. O JSON guarda exatamente as grandezas
// da planilha: [instanteUTCms,T1,T2,I1,I2,V1,V2,Pot1,Pot2].
// Potencias NAO sao recalculadas. Os resumos sao derivados sem alterar as amostras.
const INICIO = Date.parse('2026-01-01T03:00:00Z');
const FIM = Date.parse('2026-07-01T03:00:00Z');
const PASSO = 300000;
const NOMES = ['modulo-1', 'modulo-2'];
const CAMPOS = ['potencia', 'tensao', 'corrente', 'temperatura'];
const INDICE = { temperatura: 0, corrente: 2, tensao: 4, potencia: 6 };
const MAX_INTERVALO = 31 * 86400000 + 60000;

function resposta(body, status=200) {
  return new Response(JSON.stringify(body), { status, headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  }});
}
function modulo(id) { return NOMES.indexOf(id); }
function formatoPeriodo(inicio,fim,max=MAX_INTERVALO) {
  return Number.isSafeInteger(inicio) && Number.isSafeInteger(fim) &&
    inicio>=INICIO && fim<=FIM && fim>inicio && fim-inicio<=max;
}
function paramsPeriodo(url,max=MAX_INTERVALO) {
  const p=url.searchParams;
  const inicio=Number(p.get('inicioMs')),fim=Number(p.get('fimMs'));
  if(!p.has('inicioMs')||!p.has('fimMs')||!formatoPeriodo(inicio,fim,max))
    throw new Error('Selecione um intervalo entre 01/01/2026 e 30/06/2026 (máximo 31 dias).');
  return {inicio,fim};
}
const sqlFaixas = " FROM lea_blocos b, json_each(b.faixas_json) j"+
  " WHERE b.inicio_ms < ? AND b.fim_ms > ?"+
  " AND CAST(json_extract(j.value,'$.b') AS INTEGER) >= ?"+
  " AND CAST(json_extract(j.value,'$.b') AS INTEGER) < ?";
const sqlBrutos = " FROM lea_blocos b, json_each(b.dados_json) j"+
  " WHERE b.inicio_ms < ? AND b.fim_ms > ?"+
  " AND CAST(json_extract(j.value,'$[0]') AS INTEGER) >= ?"+
  " AND CAST(json_extract(j.value,'$[0]') AS INTEGER) < ?";
const binds=(inicio,fim)=>[fim,inicio,inicio,fim];
function x(path) {return "json_extract(j.value,'$."+path+"')";}
function bruto(ind) {return "json_extract(j.value,'$["+(ind+1)+"]')";}
function coluna(c,mod) {return INDICE[c]+mod;}
function origemMetricas(c,mod,modo) {
  const i=coluna(c,mod);
  return {
    min:x('m.'+(modo==='geracao'?'gen':'all')+'['+i+'][0]'),
    max:x('m.'+(modo==='geracao'?'gen':'all')+'['+i+'][1]'),
    minMs:x('m.'+(modo==='geracao'?'gen':'all')+'['+i+'][2]'),
    maxMs:x('m.'+(modo==='geracao'?'gen':'all')+'['+i+'][3]'),
    soma:x('m.'+(modo==='geracao'?'gen':'all')+'['+i+'][4]'),
    area:x((modo==='geracao'?'wg':'wa')+'['+i+']')
  };
}
function contagem(mod,modo){return modo==='geracao'?x('ng['+mod+']'):x('n');}
function duracao(mod,modo){return modo==='geracao'?x('cg['+mod+']'):x('ca');}
function estatisticas(r,modo,mod){
  const cobertura=Number(r.cobertura||0),q=Number(r.quantidade||0);
  const est={};
  for(const c of CAMPOS){
    const valor=r[c+'_weighted'];const media=cobertura>0? Number(valor||0)/cobertura : q>0?Number(r[c+'_sum']||0)/q:null;
    est[c]={minimo:r[c+'_min']??null,maximo:r[c+'_max']??null,media};
  }
  return {quantidade:q,cobertura,estatisticas:est,
    energiaWh:Number(r.potencia_weighted||0)/3600000};
}
function verificarModo(p) {
  const modo=p.get('modo')||'completo';
  if(modo!=='completo'&&modo!=='geracao')throw new Error('Modo inválido.');
  return modo;
}
function validarModulos(p){
  const ids=(p.get('modulos')||'').split(',').filter(Boolean);
  if(!ids.length||ids.length>2||new Set(ids).size!==ids.length||ids.some(id=>modulo(id)<0))
    throw new Error('Selecione o Módulo 1, o Módulo 2 ou ambos.');
  return ids;
}
async function estats(env,inicio,fim,modo,mod){
  const q=contagem(mod,modo),d=duracao(mod,modo);
  const colunas=[`SUM(${q}) AS quantidade`,`SUM(${d}) AS cobertura`];
  for(const c of CAMPOS){
    const e=origemMetricas(c,mod,modo);
    colunas.push(`MIN(${e.min}) AS ${c}_min`,`MAX(${e.max}) AS ${c}_max`,
      `SUM(${e.soma}) AS ${c}_sum`,`SUM(${e.area}) AS ${c}_weighted`);
  }
  const r=await env.DB.prepare('SELECT '+colunas.join(',')+sqlFaixas).bind(...binds(inicio,fim)).first();
  const result=estatisticas(r||{},modo,mod),extremos={};
  if(result.quantidade){
    const whens=[],arg=[];
    for(const c of CAMPOS){
      const e=origemMetricas(c,mod,modo);
      whens.push(`MIN(CASE WHEN ${e.min}=? THEN ${e.minMs} END) AS ${c}_min_ms`);
      arg.push(result.estatisticas[c].minimo);
      whens.push(`MIN(CASE WHEN ${e.max}=? THEN ${e.maxMs} END) AS ${c}_max_ms`);
      arg.push(result.estatisticas[c].maximo);
    }
    const ts=await env.DB.prepare('SELECT '+whens.join(',')+sqlFaixas)
      .bind(...arg,...binds(inicio,fim)).first();
    for(const c of CAMPOS)extremos[c]={
      minimo:{valor:result.estatisticas[c].minimo,instanteMs:ts?.[c+'_min_ms']??null},
      maximo:{valor:result.estatisticas[c].maximo,instanteMs:ts?.[c+'_max_ms']??null}
    };
  }
  return {...result,extremos};
}
async function serie(env,inicio,fim,modo,mod){
  const largura=Math.max(PASSO,Math.ceil((fim-inicio)/240/PASSO)*PASSO);
  const q=contagem(mod,modo),campos=CAMPOS.map(c=>{
    const p=origemMetricas(c,mod,modo);
    return `CASE WHEN SUM(${q})>0 THEN SUM(${p.soma})/SUM(${q}) ELSE NULL END AS ${c}`;
  });
  const sql='SELECT CAST((CAST('+x('b')+' AS INTEGER)-?)/? AS INTEGER) AS faixa,'+
    `MIN(${x('b')}) AS instante_ms,SUM(${q}) AS quantidade,`+campos.join(',')+
    sqlFaixas+' GROUP BY faixa HAVING SUM('+q+')>0 ORDER BY faixa';
  const rows=(await env.DB.prepare(sql).bind(inicio,largura,...binds(inicio,fim)).all()).results||[];
  return {largura,pontos:rows.map(r=>({instanteMs:r.instante_ms,quantidade:r.quantidade,
    potencia:r.potencia,tensao:r.tensao,corrente:r.corrente,temperatura:r.temperatura}))};
}
export async function analisarLea(url,env,apenasSerie=false){
  try{
    const {inicio,fim}=paramsPeriodo(url);
    const modo=verificarModo(url.searchParams),ids=validarModulos(url.searchParams);
    const resultados=[];
    let largura=PASSO;
    for(const id of ids){
      const mod=modulo(id);
      const [est,s]=await Promise.all([estats(env,inicio,fim,modo,mod),serie(env,inicio,fim,modo,mod)]);
      largura=s.largura;
      resultados.push({moduloId:id,quantidade:est.quantidade,
        ...(apenasSerie?{}:{energiaWh:est.energiaWh,
          coberturaPercentual:Math.min(100,100*est.cobertura/(fim-inicio)),
          horasCobertas:est.cobertura/3600000,estatisticas:est.estatisticas}),
        extremos:est.extremos,pontos:s.pontos});
    }
    return resposta({inicioMs:inicio,fimMs:fim,modo,intervaloGraficoMs:largura,
      fonte:'lea',modulos:resultados,
      aviso:'Dados experimentais originais do LEA. Resumos por faixas de cinco minutos; nenhum valor de potência foi recalculado.'});
  }catch(err){return resposta({erro:err.message},400)}
}
const SQL_BRUTO_CAMPOS=[
  `${bruto(0)} AS temperatura1`,`${bruto(1)} AS temperatura2`,
  `${bruto(2)} AS corrente1`,`${bruto(3)} AS corrente2`,
  `${bruto(4)} AS tensao1`,`${bruto(5)} AS tensao2`,
  `${bruto(6)} AS potencia1`,`${bruto(7)} AS potencia2`
].join(',');
function mapLeitura(r,mod){const s=mod+1;return {
  moduloId:NOMES[mod],timestamp:new Date(Number(r.ms)).toISOString(),instanteMs:Number(r.ms),
  temperatura:r['temperatura'+s],corrente:r['corrente'+s],tensao:r['tensao'+s],
  potencia:r['potencia'+s],simulado:false,origem:'lea'
};}
export async function historicoLea(url,env){
  const p=url.searchParams;
  const mod=modulo(p.get('moduloId'));
  const dia=p.get('dia');
  if(mod<0)return resposta({erro:'Módulo inválido.'},400);
  if(!/^2026-(0[1-6])-(0[1-9]|[12][0-9]|3[01])$/.test(dia||''))
    return resposta({erro:'Selecione uma data entre janeiro e junho de 2026.'},400);
  const inicio=Date.parse(dia+'T03:00:00Z');
  if(!Number.isFinite(inicio)||new Date(inicio-10800000).toISOString().slice(0,10)!==dia)
    return resposta({erro:'Data inválida.'},400);
  const fim=inicio+86400000;
  if(!formatoPeriodo(inicio,fim,86400000))return resposta({erro:'Dia fora do período do LEA.'},400);
  const limite=Number(p.get('limite')||3000);
  if(!Number.isSafeInteger(limite)||limite<1||limite>3000)
    return resposta({erro:'Limite inválido.'},400);
  const sql='SELECT '+bruto(-1)+' AS ms,'+SQL_BRUTO_CAMPOS+sqlBrutos+
    ' ORDER BY ms DESC LIMIT ?';
  const rows=(await env.DB.prepare(sql).bind(...binds(inicio,fim),limite).all()).results||[];
  const lista=rows.reverse().map(r=>mapLeitura(r,mod));
  // Energia estimada somente para o painel; potencias armazenadas permanecem as originais.
  let acumulado=0;
  lista.forEach((r,i)=>{
    const prev=lista[i-1];if(prev){const delta=r.instanteMs-prev.instanteMs;
      if(delta>0&&delta<=1200000)acumulado+=(prev.potencia+r.potencia)*delta/7200000;
    }
    r.energiaWh=acumulado;
  });
  return resposta(lista);
}

// A exportacao original preserva todos os valores armazenados. A agregacao de 1 min
// utiliza os registros originais; a de 5 min usa resumos da mesma base.
export async function exportarLea(url,env){
 try{
  const p=url.searchParams,mod=modulo(p.get('moduloId'));
  const res=p.get('resolucao')||'5min',modo=verificarModo(p);
  const limites={original:86400000,'1min':7*86400000,'5min':MAX_INTERVALO};
  if(mod<0)throw new Error('Módulo inválido.');
  if(!Object.hasOwn(limites,res))throw new Error('Resolução inválida.');
  const {inicio,fim}=paramsPeriodo(url,limites[res]);
  const fonte=NOMES[mod];
  if(res==='original'){
    const cursor=p.get('cursorMs')===null?inicio-1:Number(p.get('cursorMs'));
    if(!Number.isSafeInteger(cursor)||cursor<inicio-1||cursor>=fim)throw new Error('Cursor inválido.');
    const pred=modo==='geracao'?` AND ${bruto(6+mod)}>0`:'';
    const sql='SELECT '+bruto(-1)+' AS ms,'+SQL_BRUTO_CAMPOS+sqlBrutos+
      ' AND '+bruto(-1)+' > ?'+pred+' ORDER BY ms ASC LIMIT 1001';
    const rows=(await env.DB.prepare(sql).bind(...binds(inicio,fim),cursor).all()).results||[];
    const temProxima=rows.length>1000,amostras=rows.slice(0,1000);
    const pontos=amostras.map(r=>({...mapLeitura(r,mod),quantidade:1}));
    return resposta({moduloId:fonte,modo,resolucao:res,inicioMs:inicio,fimMs:fim,pontos,
      proximo:temProxima?{cursorMs:Number(amostras.at(-1).ms)}:null});
  }
  const faixaMs=res==='1min'?60000:PASSO;
  const cursor=p.get('cursorMs')===null?inicio:Number(p.get('cursorMs'));
  if(!Number.isSafeInteger(cursor)||cursor<inicio||cursor>=fim||(cursor-inicio)%faixaMs!==0)
    throw new Error('Cursor inválido.');
  const limiteFim=Math.min(fim,cursor+1000*faixaMs);
  let sql,bind;
  if(res==='1min'){
    const pred=modo==='geracao'?` AND ${bruto(6+mod)}>0`:'';
    const metricas=CAMPOS.map(c=>'AVG('+bruto(coluna(c,mod))+') AS '+c).join(',');
    sql='SELECT CAST(('+bruto(-1)+'-?)/? AS INTEGER) AS faixa,'+
      'COUNT(*) AS quantidade,'+metricas+sqlBrutos+' AND '+bruto(-1)+' >= ? AND '+bruto(-1)+' < ?'+pred+
      ' GROUP BY faixa ORDER BY faixa';
    bind=[inicio,faixaMs,...binds(cursor,limiteFim),cursor,limiteFim];
  }else{
    const n=contagem(mod,modo);
    const metricas=CAMPOS.map(c=>{
      const m=origemMetricas(c,mod,modo);
      return 'SUM('+m.soma+') / SUM('+n+') AS '+c;
    }).join(',');
    sql='SELECT CAST(('+x('b')+'-?)/? AS INTEGER) AS faixa,SUM('+n+') AS quantidade,'+
      metricas+sqlFaixas+' GROUP BY faixa HAVING SUM('+n+')>0 ORDER BY faixa';
    bind=[inicio,faixaMs,...binds(cursor,limiteFim)];
  }
  const rows=(await env.DB.prepare(sql).bind(...bind).all()).results||[];
  const pontos=rows.map(r=>({instanteMs:inicio+Number(r.faixa)*faixaMs,
    quantidade:r.quantidade,tensao:r.tensao,corrente:r.corrente,
    temperatura:r.temperatura,potencia:r.potencia,simulado:false,origem:'lea'}));
  return resposta({moduloId:fonte,modo,resolucao:res,inicioMs:inicio,fimMs:fim,pontos,
    proximo:limiteFim<fim?{cursorMs:limiteFim}:null});
 }catch(err){return resposta({erro:err.message},400)}
}
export { INICIO as LEA_INICIO_MS, FIM as LEA_FIM_MS };

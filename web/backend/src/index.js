import {verificarSessao,corsPermitido} from "./auth.js";
import {analisarLea,historicoLea,exportarLea} from "./lea.js";
// API Cloudflare Workers: consultas autenticadas por Clerk; escrita autenticada por ESP32.
const MODULOS = ["modulo-1", "modulo-2"];

// Aceita leituras de ESP32 com firmware antigo (moduloId/painelId),
// mas grava e consulta sempre os identificadores novos no D1.
function normalizarModuloId(id) {
  if (id === "painel-1") return "modulo-1";
  if (id === "painel-2") return "modulo-2";
  return id;
}
const MAX_BODY_BYTES = 1024;

function responder(dados, status = 200, metodo = "GET") {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  return new Response(JSON.stringify(dados), { status, headers });
}

function leituraValida(d) {
  return d && typeof d === "object" && !Array.isArray(d) &&
    MODULOS.includes(d.moduloId) &&
    ["tensao", "corrente", "temperatura"].every(c => typeof d[c] === "number" && Number.isFinite(d[c])) &&
    d.tensao >= 0 && d.tensao <= 25 &&
    d.corrente >= 0 && d.corrente <= 20 &&
    d.temperatura >= -40 && d.temperatura <= 100 &&
    (d.simulado === undefined || typeof d.simulado === "boolean");
}

function modelar(r) {
  return {
    id: r.id, moduloId: r.modulo_id, timestamp: r.timestamp,
    tensao: r.tensao, corrente: r.corrente, temperatura: r.temperatura,
    potencia: r.potencia, energiaWh: r.energia_wh, simulado: Boolean(r.simulado)
  };
}

function compararTokens(recebido, esperado) {
  if (typeof recebido !== "string" || typeof esperado !== "string" || !esperado) return false;
  const enc = new TextEncoder();
  const a = enc.encode(recebido), b = enc.encode(esperado);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

async function receber(request, env) {
  const tamanho = Number(request.headers.get("content-length"));
  if (Number.isFinite(tamanho) && tamanho > MAX_BODY_BYTES)
    return responder({ erro: "Corpo muito grande" }, 413, "POST");
  let texto;
  try { texto = await request.text(); }
  catch { return responder({ erro: "Falha ao ler requisição" }, 400, "POST"); }
  if (new TextEncoder().encode(texto).length > MAX_BODY_BYTES)
    return responder({ erro: "Corpo muito grande" }, 413, "POST");
  let dados;
  try { dados = JSON.parse(texto); }
  catch { return responder({ erro: "JSON inválido" }, 400, "POST"); }
  // Compatibilidade retroativa: firmware existente ainda pode enviar painelId.
  if (!dados || typeof dados !== "object" || Array.isArray(dados))
    return responder({ erro: "Leitura inválida" }, 400, "POST");
  dados.moduloId = normalizarModuloId(dados.moduloId ?? dados.painelId);
  if (!leituraValida(dados)) return responder({ erro: "Leitura inválida" }, 400, "POST");

  const esperado = dados.moduloId === "modulo-1" ? env.PANEL_1_TOKEN : env.PANEL_2_TOKEN;
  if (!esperado) return responder({ erro: "Credencial não configurada no servidor" }, 503, "POST");
  const header = request.headers.get("authorization") || "";
  const recebido = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!compararTokens(recebido, esperado)) return responder({ erro: "Não autorizado" }, 401, "POST");

  const agora = Date.now();
  const potencia = Math.round(dados.tensao * dados.corrente * 100) / 100;
  // Nao herda energia de registros ficticios 'demo'. O acumulado da ESP32
  // permanece independente por modulo e pelo tipo (simulado ou real).
  const anterior = await env.DB.prepare(
    "SELECT instante_ms, potencia, energia_wh FROM leituras " +
    "WHERE modulo_id = ? AND simulado = ? AND origem = 'esp32' " +
    "ORDER BY instante_ms DESC, id DESC LIMIT 1"
  ).bind(dados.moduloId, dados.simulado === true ? 1 : 0).first();
  const delta = anterior ? (agora - anterior.instante_ms) / 1000 : 0;
  const incremento = anterior && delta > 0 && delta <= 60
    ? (anterior.potencia + potencia) / 2 * delta / 3600 : 0;
  const energiaWh = Math.round(((anterior?.energia_wh ?? 0) + incremento) * 1e6) / 1e6;
  const timestamp = new Date(agora).toISOString();
  const insert = await env.DB.prepare(
    "INSERT INTO leituras (modulo_id, timestamp, instante_ms, tensao, corrente, temperatura, potencia, energia_wh, simulado, origem) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'esp32')"
  ).bind(dados.moduloId, timestamp, agora, dados.tensao, dados.corrente,
         dados.temperatura, potencia, energiaWh, dados.simulado === true ? 1 : 0).run();
  return responder({
    id: insert.meta?.last_row_id ?? null, moduloId: dados.moduloId, timestamp,
    tensao: dados.tensao, corrente: dados.corrente, temperatura: dados.temperatura,
    potencia, energiaWh, simulado: dados.simulado === true
  }, 201, "POST");
}

async function resumo(env) {
  const leituras = await Promise.all(MODULOS.map(id => env.DB.prepare(
    "SELECT * FROM leituras WHERE modulo_id = ? ORDER BY instante_ms DESC, id DESC LIMIT 1"
  ).bind(id).first()));
  return responder(leituras.filter(Boolean).map(modelar));
}

async function historico(url, env) {
  const moduloId = normalizarModuloId(url.searchParams.get("moduloId") ?? url.searchParams.get("painelId"));
  if (!MODULOS.includes(moduloId))
    return responder({ erro: "Informe moduloId=modulo-1 ou modulo-2" }, 400);
  const parametro = url.searchParams.get("limite");
  const limite = parametro === null ? 100 : Number(parametro);
  if (!Number.isInteger(limite) || limite < 1 || limite > 200)
    return responder({ erro: "limite deve ser inteiro de 1 a 200" }, 400);

  const fonte = url.searchParams.get("fonte");
  if (fonte !== null && fonte !== "demo" && fonte !== "esp32")
    return responder({ erro: "fonte deve ser demo ou esp32" }, 400);

  // Datas do dashboard são interpretadas no horário de Fortaleza (UTC-3).
  const dia = url.searchParams.get("dia");
  let inicioMs = null;
  if (dia !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia))
      return responder({ erro: "dia deve usar YYYY-MM-DD" }, 400);
    inicioMs = Date.parse(dia + "T03:00:00.000Z");
    if (!Number.isFinite(inicioMs) ||
        new Date(inicioMs - 3 * 3600000).toISOString().slice(0, 10) !== dia)
      return responder({ erro: "Data inválida" }, 400);
  }

  let sql = "SELECT * FROM leituras WHERE modulo_id = ?";
  const args = [moduloId];
  if (inicioMs !== null) {
    sql += " AND instante_ms >= ? AND instante_ms < ?";
    args.push(inicioMs, inicioMs + 86400000);
  }
  if (fonte !== null) {
    sql += " AND origem = ?";
    args.push(fonte);
  }
  sql += " ORDER BY instante_ms DESC, id DESC LIMIT ?";
  args.push(limite);
  const dados = await env.DB.prepare(sql).bind(...args).all();
  return responder((dados.results ?? []).reverse().map(modelar));
}

// Datas são derivadas dos próprios dados importados, sem depender do dia atual.
// Serie diaria da ESP32: medias de 5 minutos calculadas no D1.
// Cada faixa tambem contem a ultima medicao ORIGINAL para os indicadores.
async function leiturasDia(url,env) {
  const q=url.searchParams;
  if(q.getAll("moduloId").length!==1||q.getAll("dia").length!==1)
    return responder({erro:"Informe moduloId e dia uma unica vez"},400);
  const moduloId=normalizarModuloId(q.get("moduloId")),dia=q.get("dia");
  // Sem filtro: mantém comportamento atual de "Hoje"; com simulado=1: apenas o ensaio.
  const somenteSimulados=q.get("simulado")==="1";
  if(q.getAll("simulado").length>1 ||
    (q.has("simulado") && !somenteSimulados))
    return responder({erro:"simulado deve ser 1"},400);
  if(!MODULOS.includes(moduloId))return responder({erro:"Modulo invalido"},400);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dia))
    return responder({erro:"Data invalida"},400);
  const inicio=Date.parse(dia+"T03:00:00.000Z"); // Fortaleza, UTC-3
  if(!Number.isFinite(inicio)||
    new Date(inicio-10800000).toISOString().slice(0,10)!==dia)
    return responder({erro:"Data invalida"},400);
  const sql=[
    "WITH faixas AS (",
    "SELECT CAST((instante_ms - ?) / 300000 AS INTEGER) AS faixa,",
    "ROW_NUMBER() OVER (PARTITION BY CAST((instante_ms - ?) / 300000 AS INTEGER)",
    "ORDER BY instante_ms DESC,id DESC) AS ordem,",
    "instante_ms,potencia,tensao,corrente,temperatura,energia_wh,simulado",
    "FROM leituras WHERE modulo_id = ? AND origem = 'esp32'" +
      (somenteSimulados ? " AND simulado = 1" : ""),
    "AND instante_ms >= ? AND instante_ms < ?)",
    "SELECT faixa,COUNT(*) AS quantidade,",
    "AVG(potencia) AS potencia,AVG(tensao) AS tensao,",
    "AVG(corrente) AS corrente,AVG(temperatura) AS temperatura,",
    "MAX(CASE WHEN ordem=1 THEN instante_ms END) AS original_ms,",
    "MAX(CASE WHEN ordem=1 THEN potencia END) AS original_potencia,",
    "MAX(CASE WHEN ordem=1 THEN tensao END) AS original_tensao,",
    "MAX(CASE WHEN ordem=1 THEN corrente END) AS original_corrente,",
    "MAX(CASE WHEN ordem=1 THEN temperatura END) AS original_temperatura,",
    "MAX(CASE WHEN ordem=1 THEN energia_wh END) AS original_energia_wh,",
    "MAX(CASE WHEN ordem=1 THEN simulado END) AS original_simulado,",
    "MIN(CASE WHEN simulado=1 THEN energia_wh END) AS energia_sim_min,",
    "MAX(CASE WHEN simulado=1 THEN energia_wh END) AS energia_sim_max,",
    "MIN(CASE WHEN simulado=0 THEN energia_wh END) AS energia_real_min,",
    "MAX(CASE WHEN simulado=0 THEN energia_wh END) AS energia_real_max",
    "FROM faixas GROUP BY faixa ORDER BY faixa"
  ].join(" ");
  const dados=(await env.DB.prepare(sql)
    .bind(inicio,inicio,moduloId,inicio,inicio+86400000).all()).results??[];
  const energiaInicial={"0":null,"1":null},energiaFinal={"0":null,"1":null};
  let quantidade=0;
  const pontos=dados.map(r=>{
    const faixa=Number(r.faixa);
    if(!Number.isInteger(faixa)||faixa<0||faixa>=288)
      throw Error("Faixa diaria invalida");
    quantidade+=Number(r.quantidade);
    for(const tipo of [0,1]){
      const mn=r[tipo?"energia_sim_min":"energia_real_min"];
      const mx=r[tipo?"energia_sim_max":"energia_real_max"];
      if(mn!=null)energiaInicial[tipo]=energiaInicial[tipo]===null?
        Number(mn):Math.min(energiaInicial[tipo],Number(mn));
      if(mx!=null)energiaFinal[tipo]=energiaFinal[tipo]===null?
        Number(mx):Math.max(energiaFinal[tipo],Number(mx));
    }
    return {
      timestamp:new Date(inicio+faixa*300000).toISOString(),
      quantidade:Number(r.quantidade), potencia:Number(r.potencia),
      tensao:Number(r.tensao),corrente:Number(r.corrente),
      temperatura:Number(r.temperatura),
      original:{
        timestamp:new Date(Number(r.original_ms)).toISOString(),
        potencia:Number(r.original_potencia),tensao:Number(r.original_tensao),
        corrente:Number(r.original_corrente),temperatura:Number(r.original_temperatura),
        energiaWh:Number(r.original_energia_wh),simulado:Boolean(r.original_simulado)
      }
    };
  });
  // Acumulados monotonicamente separados por modulo e tipo de simulacao.
  const energiaDiaWh=Math.round([0,1].reduce((s,t)=>s+
    (energiaInicial[t]===null?0:Math.max(0,energiaFinal[t]-energiaInicial[t])),0)*1e6)/1e6;
  return responder({moduloId,dia,intervaloMin:5,quantidade,pontos,
    ultima:pontos.at(-1)?.original??null,energiaDiaWh,energiaInicial,energiaFinal});
}

async function diasSimulados(env) {
  const dados = await env.DB.prepare(
    "SELECT DISTINCT date(instante_ms / 1000, 'unixepoch', '-3 hours') AS dia " +
    "FROM leituras WHERE origem = 'demo' AND simulado = 1 " +
    "ORDER BY dia DESC LIMIT 3"
  ).all();
  return responder({ dias: (dados.results ?? []).map(r => r.dia).reverse() });
}

// Online significa que houve um POST autenticado da ESP32 nos últimos 90 s.
// Os dados importados por SQL nunca são contabilizados como conexão da ESP32.
async function statusDispositivos(env) {
  const agora = Date.now();
  const resultados = await Promise.all(MODULOS.map(async moduloId => {
    const leitura = await env.DB.prepare(
      "SELECT instante_ms FROM leituras " +
      "WHERE modulo_id = ? AND origem = 'esp32' AND instante_ms >= ? " +
      "ORDER BY instante_ms DESC, id DESC LIMIT 1"
    ).bind(moduloId, agora - 90000).first();
    return {
      moduloId, online: Boolean(leitura),
      ultimaLeitura: leitura ? new Date(leitura.instante_ms).toISOString() : null
    };
  }));
  return responder(resultados);
}


// Consulta histórica por intervalo, com agregação feita no D1.
// inicioMs é inclusivo e fimMs exclusivo (ambos UTC em milissegundos).
// Máximo de 31 dias por solicitação; no máximo 240 pontos por série.
async function analiseHistorica(url, env) {
  const q = url.searchParams;
  // Rejeita parametros repetidos: URLSearchParams.get() ignora os demais valores.
  if(q.getAll("modulos").length>1||q.getAll("paineis").length>1)
    return responder({erro:"Informe modulos apenas uma vez"},400);
  const inicio = Number(q.get("inicioMs"));
  const fim = Number(q.get("fimMs"));
  const ids = (q.get("modulos") || q.get("paineis") || "").split(",").filter(Boolean).map(normalizarModuloId);
  const modo=q.get("modo")||"completo";
  if(modo!=="completo"&&modo!=="geracao")
    return responder({erro:"Modo de análise inválido"},400);
  // Energia apenas entre duas leituras consecutivas que efetivamente geraram.
  // A filtragem externa exclui noites dos mínimos, máximos e médias.
  const filtroGeracao=modo==="geracao"?" AND potencia > 0":"";
  const segmentoGeracao=modo==="geracao"?" AND potencia > 0 AND prox_potencia > 0":"";
  if (!Number.isSafeInteger(inicio) || !Number.isSafeInteger(fim) ||
      inicio < Date.UTC(2020,0,1) || fim <= inicio || fim - inicio > 31*86400000 + 60000)
    return responder({ erro: "Intervalo inválido: máximo de 31 dias" }, 400);
  if (!ids.length || ids.length > 2 || new Set(ids).size !== ids.length ||
      !ids.every(id => MODULOS.includes(id)))
    return responder({ erro: "Escolha modulo-1, modulo-2 ou ambos" }, 400);

  const resultados = [];
  const largura = Math.max(60000, Math.ceil((fim - inicio) / 240 / 60000) * 60000);

  for (const moduloId of ids) {
    // Usa as leituras ORIGINAIS no cálculo: a série reduzida nunca é
    // utilizada para máximos, mínimos, médias ou energia.
    // Lacunas > 20 min (demo) ou > 60 s (ESP32) não são integradas.
    const estatSql = [
      "WITH amostras AS (",
      "SELECT instante_ms, potencia, tensao, corrente, temperatura, origem,",
      "LEAD(instante_ms) OVER (ORDER BY instante_ms, id) AS prox_ms,",
      "LEAD(origem) OVER (ORDER BY instante_ms, id) AS prox_origem,",
      "LEAD(potencia) OVER (ORDER BY instante_ms, id) AS prox_potencia,",
      "LEAD(tensao) OVER (ORDER BY instante_ms, id) AS prox_tensao,",
      "LEAD(corrente) OVER (ORDER BY instante_ms, id) AS prox_corrente,",
      "LEAD(temperatura) OVER (ORDER BY instante_ms, id) AS prox_temperatura",
      "FROM leituras WHERE modulo_id = ? AND instante_ms >= ? AND instante_ms < ?",
      "), segmentos AS (SELECT *, CASE",
      "WHEN prox_origem = origem AND prox_ms > instante_ms AND",
      "prox_ms - instante_ms <= CASE WHEN origem = 'demo' THEN 1200000 ELSE 60000 END"+segmentoGeracao,
      "THEN prox_ms - instante_ms ELSE 0 END AS duracao FROM amostras)",
      "SELECT COUNT(*) AS quantidade, COALESCE(SUM(duracao), 0) AS cobertura_ms,",
      "COALESCE(SUM(CASE WHEN duracao > 0 THEN (potencia+prox_potencia)/2*duracao ELSE 0 END)/3600000,0) AS energia_wh,",
      ...["potencia","tensao","corrente","temperatura"].flatMap(c=>[
        "MIN("+c+") AS "+c+"_min, MAX("+c+") AS "+c+"_max,",
        "CASE WHEN SUM(duracao)>0 THEN SUM(CASE WHEN duracao>0 THEN ("+c+"+prox_"+c+")/2*duracao ELSE 0 END)/SUM(duracao)",
        "ELSE AVG("+c+") END AS "+c+"_media" + (c==="temperatura"?"":",")
      ]),
      "FROM segmentos WHERE 1=1"+filtroGeracao
    ].join(" ").replace(/, FROM segmentos/, " FROM segmentos");
    const resumo = await env.DB.prepare(estatSql).bind(moduloId, inicio, fim).first();
    const indicadores = {};
    const nomes = ["potencia","tensao","corrente","temperatura"];
    for (const nome of nomes) {
      indicadores[nome] = {
        minimo: resumo[nome+"_min"],
        media: resumo[nome+"_media"],
        maximo: resumo[nome+"_max"]
      };
    }
    const quantidade = Number(resumo.quantidade || 0);
    const extremos = {};
    if (quantidade) {
      const quandoSql = "SELECT " +
        nomes.flatMap(c=>[
          "MIN(CASE WHEN "+c+" = ? THEN instante_ms END) AS "+c+"_min_ms",
          "MIN(CASE WHEN "+c+" = ? THEN instante_ms END) AS "+c+"_max_ms"
        ]).join(", ") +
        " FROM leituras WHERE modulo_id = ? AND instante_ms >= ? AND instante_ms < ?"+filtroGeracao;
      const args = nomes.flatMap(c=>[indicadores[c].minimo,indicadores[c].maximo]);
      const quando = await env.DB.prepare(quandoSql).bind(...args,moduloId,inicio,fim).first();
      for (const nome of nomes) {
        extremos[nome] = {
          minimo: { instanteMs: quando[nome+"_min_ms"], valor: indicadores[nome].minimo },
          maximo: { instanteMs: quando[nome+"_max_ms"], valor: indicadores[nome].maximo }
        };
      }
    }
    const pontosSql = "SELECT CAST((instante_ms - ?) / ? AS INTEGER) AS faixa, " +
      "MIN(instante_ms) AS instante_ms, COUNT(*) AS quantidade, " +
      nomes.map(c=>"AVG("+c+") AS "+c).join(", ") +
      " FROM leituras WHERE modulo_id = ? AND instante_ms >= ? AND instante_ms < ?"+filtroGeracao+" " +
      "GROUP BY faixa ORDER BY faixa";
    const pontos = (await env.DB.prepare(pontosSql)
      .bind(inicio,largura,moduloId,inicio,fim).all()).results || [];
    resultados.push({
      moduloId, quantidade, energiaWh: resumo.energia_wh || 0,
      coberturaPercentual: Math.min(100, Math.max(0, 100*Number(resumo.cobertura_ms||0)/(fim-inicio))),
      horasCobertas: Number(resumo.cobertura_ms||0)/3600000,
      estatisticas: indicadores, extremos,
      pontos: pontos.map(p=>({
        instanteMs:p.instante_ms, quantidade:p.quantidade,
        potencia:p.potencia,tensao:p.tensao,corrente:p.corrente,temperatura:p.temperatura
      }))
    });
  }
  return responder({inicioMs:inicio,fimMs:fim,modo,intervaloGraficoMs:largura,
    aviso:modo==="geracao"
      ?"Somente leituras com potência maior que zero; médias ponderadas por intervalos com geração contínua. Energia trapezoidal sem lacunas nem períodos sem geração. Cobertura indica fração do período com geração válida."
      :"Médias ponderadas pelo tempo dos intervalos válidos; energia trapezoidal. Lacunas não são consideradas geração zero.",
    modulos:resultados});
}


// Série em janela móvel, independente do resumo estatístico completo.
// O frontend consulta esta rota ao alterar o zoom ou arrastar o gráfico.
async function serieHistorica(url, env) {
  const params=url.searchParams;
  if(params.getAll("modulos").length>1||params.getAll("paineis").length>1)
    return responder({erro:"Informe modulos apenas uma vez"},400);
  const inicio=Number(params.get("inicioMs"));
  const fim=Number(params.get("fimMs"));
  const modulos=(params.get("modulos")||params.get("paineis")||"").split(",").filter(Boolean).map(normalizarModuloId);
  const modo=params.get("modo")||"completo";
  if(modo!=="completo"&&modo!=="geracao")
    return responder({erro:"Modo de análise inválido"},400);
  const filtroGeracao=modo==="geracao"?" AND potencia > 0":"";
  if(!params.has("inicioMs")||!params.has("fimMs")||
     !Number.isSafeInteger(inicio)||!Number.isSafeInteger(fim)||
     inicio<Date.UTC(2020,0,1)||fim<=inicio||fim-inicio>31*86400000+60000)
    return responder({erro:"Intervalo de zoom inválido (máximo 31 dias)"},400);
  if(!modulos.length||modulos.length>2||new Set(modulos).size!==modulos.length||
     !modulos.every(id=>MODULOS.includes(id)))
    return responder({erro:"Selecione um ou dois módulos válidos"},400);

  const campos=["potencia","tensao","corrente","temperatura"];
  const largura=Math.max(60000,Math.ceil((fim-inicio)/240/60000)*60000);
  const saida=[];
  for(const moduloId of modulos){
    const intervalo=" FROM leituras WHERE modulo_id = ? AND instante_ms >= ? AND instante_ms < ?"+filtroGeracao;
    const extremosValores=await env.DB.prepare(
      "SELECT COUNT(*) AS quantidade, "+campos.flatMap(c=>[
        "MIN("+c+") AS "+c+"_min","MAX("+c+") AS "+c+"_max"
      ]).join(", ")+intervalo
    ).bind(moduloId,inicio,fim).first();
    const quantidade=Number(extremosValores?.quantidade||0);
    const extremos={};
    if(quantidade){
      const horarioSql="SELECT "+campos.flatMap(c=>[
        "MIN(CASE WHEN "+c+" = ? THEN instante_ms END) AS "+c+"_min_ms",
        "MIN(CASE WHEN "+c+" = ? THEN instante_ms END) AS "+c+"_max_ms"
      ]).join(", ")+intervalo;
      const args=campos.flatMap(c=>[extremosValores[c+"_min"],extremosValores[c+"_max"]]);
      const horarios=await env.DB.prepare(horarioSql).bind(...args,moduloId,inicio,fim).first();
      for(const c of campos){
        extremos[c]={
          minimo:{valor:extremosValores[c+"_min"],instanteMs:horarios[c+"_min_ms"]},
          maximo:{valor:extremosValores[c+"_max"],instanteMs:horarios[c+"_max_ms"]}
        };
      }
    }
    const query="SELECT CAST((instante_ms-?)/? AS INTEGER) AS faixa, "+
      "MIN(instante_ms) AS instante_ms,COUNT(*) AS quantidade,"+
      campos.map(c=>"AVG("+c+") AS "+c).join(",")+intervalo+" GROUP BY faixa ORDER BY faixa";
    const rows=(await env.DB.prepare(query).bind(inicio,largura,moduloId,inicio,fim).all()).results||[];
    saida.push({moduloId,quantidade,extremos,
      pontos:rows.map(r=>({
        instanteMs:r.instante_ms,quantidade:r.quantidade,
        potencia:r.potencia,tensao:r.tensao,corrente:r.corrente,temperatura:r.temperatura
      }))
    });
  }
  return responder({inicioMs:inicio,fimMs:fim,modo,intervaloGraficoMs:largura,modulos:saida,
    aviso:modo==="geracao"
      ?"Curvas somente com leituras de potência positiva. Extremos são leituras originais dos intervalos com geração."
      :"Curvas agregadas por médias temporais. Extremos correspondem a leituras individuais da janela."});
}

// Cache oportunista por instância do Worker; sem Cloudflare KV ou plano pago.
// Entradas limitadas em quantidade e expiração; dados recentes expiram em 10 s.
// O cache não é compartilhado entre instâncias ou regiões.
const respostasHistoricas=new Map();
const pendenciasHistoricas=new Map();
const MAX_RESPOSTAS_CACHE=80;
async function comCacheHistorico(request,executar){
 // Evita ocupar a memória com URLs arbitrariamente extensas.
 if(request.url.length>500)return executar();
 const chave=request.url, agora=Date.now();
 const entrada=respostasHistoricas.get(chave);
 if(entrada&&entrada.expira>agora){
   respostasHistoricas.delete(chave);respostasHistoricas.set(chave,entrada);
   return entrada.resposta.clone();
 }
 if(entrada)respostasHistoricas.delete(chave);
 if(pendenciasHistoricas.has(chave))
   return (await pendenciasHistoricas.get(chave)).clone();
 const tarefa=(async()=>{
   const resposta=await executar();
   // Erros nunca são guardados no cache.
   if(resposta.status===200){
     const fim=Number(new URL(chave).searchParams.get("fimMs"));
     const ttl=Number.isFinite(fim)&&fim<Date.now()-60000?300000:10000;
     respostasHistoricas.set(chave,{resposta:resposta.clone(),expira:Date.now()+ttl});
     while(respostasHistoricas.size>MAX_RESPOSTAS_CACHE)
       respostasHistoricas.delete(respostasHistoricas.keys().next().value);
   }
   return resposta;
 })();
 pendenciasHistoricas.set(chave,tarefa);
 try{return (await tarefa).clone()}
 finally{pendenciasHistoricas.delete(chave)}
}


// Exportação paginada: apenas dados do intervalo selecionado; a construção
// de CSV/TXT/XLSX acontece no navegador, não no Worker Free (CPU 10 ms).
// Resolução original: até 1 dia, média 1 min: até 7 dias, média 5 min: até 31 dias.
async function exportarLeituras(url,env) {
  const q=url.searchParams;
  const inicio=Number(q.get("inicioMs")),fim=Number(q.get("fimMs"));
  const moduloId=normalizarModuloId(q.get("moduloId") ?? q.get("painelId")),modo=q.get("modo")||"completo";
  const resolucao=q.get("resolucao")||"5min";
  const limites={original:86400000,"1min":7*86400000,"5min":31*86400000+60000};
  if(!MODULOS.includes(moduloId))return responder({erro:"Módulo inválido"},400);
  if(!["completo","geracao"].includes(modo))return responder({erro:"Modo inválido"},400);
  if(!Object.hasOwn(limites,resolucao))return responder({erro:"Resolução inválida"},400);
  if(!q.has("inicioMs")||!q.has("fimMs")||
     !Number.isSafeInteger(inicio)||!Number.isSafeInteger(fim)||
     inicio<Date.UTC(2020,0,1)||fim<=inicio||fim-inicio>limites[resolucao])
    return responder({erro:"Período maior que o permitido para esta resolução"},400);

  const filtro=modo==="geracao"?" AND potencia > 0":"";
  if(resolucao==="original"){
    // O cursor composto preserva leituras com timestamp coincidente.
    // LIMIT 1001 distingue última página de próxima sem COUNT extra.
    const cm=q.get("cursorMs")===null?inicio-1:Number(q.get("cursorMs"));
    const cid=q.get("cursorId")===null?0:Number(q.get("cursorId"));
    if(!Number.isSafeInteger(cm)||!Number.isSafeInteger(cid)||
       cm<inicio-1||cm>=fim||cid<0)
      return responder({erro:"Cursor inválido"},400);
    const sql="SELECT id,instante_ms,tensao,corrente,temperatura,potencia,"+
      "simulado,origem FROM leituras WHERE modulo_id = ? "+
      "AND instante_ms >= ? AND instante_ms < ? "+
      "AND (instante_ms > ? OR (instante_ms = ? AND id > ?))"+filtro+
      " ORDER BY instante_ms ASC,id ASC LIMIT 1001";
    const result=(await env.DB.prepare(sql)
      .bind(moduloId,inicio,fim,cm,cm,cid).all()).results||[];
    const temProxima=result.length>1000;
    const amostras=result.slice(0,1000);
    const ultima=amostras.at(-1);
    return responder({
      moduloId,modo,resolucao,inicioMs:inicio,fimMs:fim,
      pontos:amostras.map(r=>({
        instanteMs:r.instante_ms,tensao:r.tensao,corrente:r.corrente,
        temperatura:r.temperatura,potencia:r.potencia,
        quantidade:1,simulado:Boolean(r.simulado),origem:r.origem
      })),
      proximo:temProxima?{cursorMs:ultima.instante_ms,cursorId:ultima.id}:null
    });
  }

  const faixaMs=resolucao==="1min"?60000:300000;
  const cursor=q.get("cursorMs")===null?inicio:Number(q.get("cursorMs"));
  if(!Number.isSafeInteger(cursor)||cursor<inicio||cursor>=fim||
     (cursor-inicio)%(faixaMs*1000)!==0)
    return responder({erro:"Cursor de intervalo inválido"},400);
  const proximoFim=Math.min(fim,cursor+faixaMs*1000);
  const sql="SELECT CAST((instante_ms - ?) / ? AS INTEGER) AS faixa, "+
    "COUNT(*) AS quantidade,AVG(tensao) AS tensao,AVG(corrente) AS corrente,"+
    "AVG(temperatura) AS temperatura,AVG(potencia) AS potencia,"+
    "MIN(simulado) AS simulado_min,MAX(simulado) AS simulado_max,"+
    "MIN(origem) AS origem_min,MAX(origem) AS origem_max "+
    "FROM leituras WHERE modulo_id = ? AND instante_ms >= ? AND instante_ms < ?"+
    filtro+" GROUP BY faixa ORDER BY faixa";
  const linhas=(await env.DB.prepare(sql)
    .bind(inicio,faixaMs,moduloId,cursor,proximoFim).all()).results||[];
  return responder({
    moduloId,modo,resolucao,inicioMs:inicio,fimMs:fim,
    pontos:linhas.map(r=>({
      instanteMs:inicio+Number(r.faixa)*faixaMs,
      tensao:r.tensao,corrente:r.corrente,temperatura:r.temperatura,
      potencia:r.potencia,quantidade:r.quantidade,
      simulado:r.simulado_min===r.simulado_max?Boolean(r.simulado_min):null,
      origem:r.origem_min===r.origem_max?r.origem_min:"misto"
    })),
    proximo:proximoFim<fim?{cursorMs:proximoFim}:null
  });
}

async function tratarRequisicao(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS" && url.pathname.startsWith("/api/"))
      return corsPermitido(request,env)
        ? new Response(null,{status:204,headers:{
          "access-control-allow-methods":"GET, POST, OPTIONS",
          "access-control-allow-headers":"Authorization, Content-Type",
          "access-control-max-age":"3600"}})
        : responder({erro:"Origem não permitida"},403);
    if (url.pathname === "/api/saude" && request.method === "GET")
      return responder({ ok: true, servico: "tcc-solar-api" });
    if (!env.DB) return responder({ erro: "Banco D1 não configurado" }, 503);
    try {
      if (url.pathname === "/api/leituras" && request.method === "POST") return await receber(request, env);
      // Autenticar antes de consultar o banco ou devolver resposta histórica em cache.
      if(request.method==="GET" && url.pathname.startsWith("/api/")){
        const acesso=await verificarSessao(request,env);
        if(!acesso.ok)return responder({erro:acesso.erro},acesso.status);
        if(url.pathname==="/api/auth/me")return responder({ok:true,userId:acesso.userId});
      }
      if (url.pathname === "/api/leituras" && request.method === "GET")
        return url.searchParams.get("fonte") === "lea" ? await historicoLea(url,env) : await historico(url,env);
      if (url.pathname === "/api/leituras-dia" && request.method === "GET") return await leiturasDia(url,env);
      if (url.pathname === "/api/resumo" && request.method === "GET") return await resumo(env);
      if (url.pathname === "/api/dias-simulados" && request.method === "GET") return await diasSimulados(env);
      if (url.pathname === "/api/exportar" && request.method === "GET") return url.searchParams.get("fonte")==="lea" ? await exportarLea(url,env) : await exportarLeituras(url,env);
      if (url.pathname === "/api/analise/serie" && request.method === "GET") return await comCacheHistorico(request,()=>url.searchParams.get("fonte")==="lea" ? analisarLea(url,env,true) : serieHistorica(url,env));
      if (url.pathname === "/api/analise" && request.method === "GET") return await comCacheHistorico(request,()=>url.searchParams.get("fonte")==="lea" ? analisarLea(url,env) : analiseHistorica(url,env));
      if (url.pathname === "/api/status" && request.method === "GET") return await statusDispositivos(env);
      return responder({ erro: "Rota não encontrada" }, 404);
    } catch (e) {
      console.error("Erro interno na API:", e?.message ?? e);
      return responder({ erro: "Erro interno no servidor" }, 500);
    }
}

export default {
 async fetch(request,env){
   const resposta=await tratarRequisicao(request,env);
   const permitida=corsPermitido(request,env);
   if(permitida){
     resposta.headers.set("Access-Control-Allow-Origin",permitida);
     resposta.headers.append("Vary","Origin");
   }
   return resposta;
 }
};

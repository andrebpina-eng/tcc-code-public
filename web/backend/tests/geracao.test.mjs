import {authorizedFetch} from "./auth-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const inicio=Date.parse("2026-09-10T03:00:00Z");
const fim=inicio+86400000;
const base=(rota,modo,id)=>"https://example.workers.dev"+rota+
  "?inicioMs="+inicio+"&fimMs="+fim+"&modulos=modulo-1&modo="+modo+"&teste="+id;

function mockD1(sqls){
 return {DB:{prepare(sql){
  sqls.push(sql);
  return {bind(...args){
   return {
    async first(){
     if(sql.startsWith("WITH amostras"))return {
      quantidade:2,cobertura_ms:600000,energia_wh:15,
      potencia_min:70,potencia_max:110,potencia_media:90,
      tensao_min:17,tensao_max:18,tensao_media:17.5,
      corrente_min:4,corrente_max:6,corrente_media:5,
      temperatura_min:38,temperatura_max:43,temperatura_media:40.5
     };
     if(sql.includes("COUNT(*) AS quantidade"))return {
      quantidade:2,potencia_min:70,potencia_max:110,
      tensao_min:17,tensao_max:18,corrente_min:4,corrente_max:6,
      temperatura_min:38,temperatura_max:43
     };
     return Object.fromEntries(["potencia","tensao","corrente","temperatura"].flatMap(c=>[
      [c+"_min_ms",inicio+3600000],[c+"_max_ms",inicio+4200000]
     ]));
    },
    async all(){
     return {results:[{instante_ms:inicio+3600000,quantidade:1,
      potencia:70,tensao:17,corrente:4,temperatura:38}]};
    }
   };
  }};
 }}};
}

test("modo inválido retorna 400 nas duas rotas",async()=>{
 for(const rota of ["/api/analise","/api/analise/serie"]){
  const r=await authorizedFetch(worker,new Request(base(rota,"invalido","bad")),mockD1([]));
  assert.equal(r.status,400);
 }
});

test("completo e geração usam consultas SQL diferentes e respostas com modo",async()=>{
 const sqlGeracao=[],sqlCompleto=[];
 const rg=await authorizedFetch(worker,new Request(base("/api/analise","geracao","resumo-geracao")),mockD1(sqlGeracao));
 const rc=await authorizedFetch(worker,new Request(base("/api/analise","completo","resumo-completo")),mockD1(sqlCompleto));
 assert.equal(rg.status,200);
 assert.equal(rc.status,200);
 assert.equal((await rg.json()).modo,"geracao");
 assert.equal((await rc.json()).modo,"completo");
 assert.equal(sqlGeracao.length,3);
 assert.equal(sqlCompleto.length,3);
 // LEAD consulta as amostras originais para não conectar duas gerações separadas pela noite.
 assert.match(sqlGeracao[0],/FROM amostras\)/);
 assert.match(sqlGeracao[0],/AND potencia > 0 AND prox_potencia > 0/);
 assert.match(sqlGeracao[0],/FROM segmentos WHERE 1=1 AND potencia > 0/);
 assert.match(sqlGeracao[1],/AND potencia > 0$/);
 assert.match(sqlGeracao[2],/AND potencia > 0 GROUP BY faixa/);
 assert.doesNotMatch(sqlCompleto[0],/prox_potencia > 0/);
 assert.doesNotMatch(sqlCompleto[2],/AND potencia > 0/);
});

test("zoom de geração filtra os pontos e extremos originais",async()=>{
 const sqls=[];
 const r=await authorizedFetch(worker,new Request(base("/api/analise/serie","geracao","zoom-geracao")),mockD1(sqls));
 assert.equal(r.status,200);
 const resultado=await r.json();
 assert.equal(resultado.modo,"geracao");
 assert.equal(sqls.length,3);
 for(const sql of sqls)assert.match(sql,/AND potencia > 0/);
 assert.equal(resultado.modulos[0].extremos.potencia.maximo.valor,110);
});

test("sem geração, os extremos não são inventados e a energia é zero",async()=>{
 const queries=[];
 const env={DB:{prepare(sql){queries.push(sql);return{bind(){return{
  async first(){return{quantidade:0,cobertura_ms:0,energia_wh:0}},
  async all(){return{results:[]}}
 }}}}}};
 const r=await authorizedFetch(worker,new Request(base("/api/analise","geracao","sem-geracao")),env);
 const data=await r.json();
 assert.equal(r.status,200);
 assert.equal(data.modulos[0].quantidade,0);
 assert.equal(data.modulos[0].energiaWh,0);
 assert.deepEqual(data.modulos[0].extremos,{});
 assert.equal(data.modulos[0].pontos.length,0);
 assert.equal(queries.length,2);
});

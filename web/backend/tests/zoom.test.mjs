import {authorizedFetch} from "./auth-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
const inicio=Date.parse("2026-09-10T03:00:00Z");
const fim=inicio+4*3600000;
const url=(params={})=>{
 const query=new URLSearchParams({inicioMs:inicio,fimMs:fim,modulos:"modulo-1,modulo-2",...params});
 return "https://example.workers.dev/api/analise/serie?"+query;
};
function fakeD1(chamadas) {
 return {DB:{prepare(sql){
  chamadas.push(sql);
  return {bind(...args){
   return {
    async first(){
     if(sql.includes("COUNT(*) AS quantidade")){
      return {quantidade:3,potencia_min:10,potencia_max:140,
        tensao_min:15,tensao_max:19,corrente_min:1,corrente_max:7,
        temperatura_min:25,temperatura_max:49};
     }
     return Object.fromEntries(["potencia","tensao","corrente","temperatura"].flatMap(c=>[
      [c+"_min_ms",inicio],[c+"_max_ms",inicio+600000]
     ]));
    },
    async all(){return {results:[
     {instante_ms:inicio,quantidade:1,potencia:10,tensao:15,corrente:1,temperatura:25},
     {instante_ms:inicio+600000,quantidade:2,potencia:120,tensao:18,corrente:6,temperatura:45}
    ]}}
   };
  }};
 }}};
}
test("rejeita zoom inválido, campo ausente e módulos não previstos",async()=>{
 const env=fakeD1([]);
 for(const p of [
  {fimMs:inicio-1},{inicioMs:0},{modulos:"modulo-3"},
  {modulos:"modulo-1,modulo-1"},
  {fimMs:inicio+32*86400000}
 ]){
  const res=await authorizedFetch(worker,new Request(url(p)),env);
  assert.equal(res.status,400,JSON.stringify(p));
 }
 const semInicio=await authorizedFetch(worker,new Request("https://example.workers.dev/api/analise/serie?fimMs="+fim+"&modulos=modulo-1"),env);
 assert.equal(semInicio.status,400);
});
test("retorna séries e extremos originais para ambos, sem mexer nas estatísticas",async()=>{
 const consultas=[];
 const res=await authorizedFetch(worker,new Request(url()),fakeD1(consultas));
 assert.equal(res.status,200);
 const json=await res.json();
 assert.equal(json.modulos.length,2);
 assert.equal(json.inicioMs,inicio);
 assert.equal(json.fimMs,fim);
 assert.equal(json.modulos[0].quantidade,3);
 assert.equal(json.modulos[1].pontos.length,2);
 assert.equal(json.modulos[0].extremos.potencia.maximo.valor,140);
 assert.equal(json.modulos[0].extremos.potencia.maximo.instanteMs,inicio+600000);
 assert.ok(json.intervaloGraficoMs>=60000);
 assert.equal(consultas.length,6); // 3 consultas por módulo
 assert.equal(consultas.filter(q=>q.includes("GROUP BY faixa")).length,2);
 assert.equal(consultas.filter(q=>q.includes("MIN(CASE WHEN")).length,2);
 assert.ok(!consultas.some(q=>q.includes("LEAD("))); // não recalcule médias/energia gerais
});

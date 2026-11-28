import {authorizedFetch} from "./auth-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const ms=(s)=>Date.parse(s);
const ini=ms("2026-09-01T03:00:00Z");
const fim=ms("2026-10-01T03:00:00Z");
const url=(extras="")=>"https://example.workers.dev/api/analise?inicioMs="+ini+
  "&fimMs="+fim+"&modulos=modulo-1"+extras;
const estat={
  quantidade:3,cobertura_ms:1200000,energia_wh:20,
  potencia_min:0,potencia_max:140,potencia_media:60,
  tensao_min:0,tensao_max:19,tensao_media:17,
  corrente_min:0,corrente_max:8,corrente_media:4,
  temperatura_min:23,temperatura_max:52,temperatura_media:41
};
const pontos={
  potencia_min_ms:ini,potencia_max_ms:ini+600000,
  tensao_min_ms:ini,tensao_max_ms:ini+600000,
  corrente_min_ms:ini,corrente_max_ms:ini+600000,
  temperatura_min_ms:ini,temperatura_max_ms:ini+600000
};
function ambiente(sqls) {
 return {DB:{prepare(sql){
   sqls.push(sql);
   return {bind(...params){
     return {
       async first(){return sql.includes("WITH amostras")?estat:pontos},
       async all(){return {results:[
         {instante_ms:ini,quantidade:1,potencia:0,tensao:0,corrente:0,temperatura:23},
         {instante_ms:ini+600000,quantidade:1,potencia:140,tensao:19,corrente:8,temperatura:52}
       ]}}
     };
   }};
 }}};
}
test("rejeita intervalos inversos, acima de 31 dias e modulo inválido",async()=>{
 const env=ambiente([]);
 for(const link of [
  url().replace("fimMs="+fim,"fimMs="+ini),
  url().replace("fimMs="+fim,"fimMs="+ms("2026-11-01T03:00:00Z")),
  url().replace("modulo-1","modulo-3"),
  url()+"&modulos=modulo-1"
 ]){
  const r=await authorizedFetch(worker,new Request(link),env);
  assert.equal(r.status,400);
 }
});
test("resposta estatística consulta as leituras originais e resume série",async()=>{
 const sqls=[];
 const r=await authorizedFetch(worker,new Request(url()),ambiente(sqls));
 assert.equal(r.status,200);
 const data=await r.json();
 assert.equal(data.modulos.length,1);
 assert.equal(data.modulos[0].quantidade,3);
 assert.equal(data.modulos[0].energiaWh,20);
 assert.equal(data.modulos[0].estatisticas.potencia.maximo,140);
 assert.equal(data.modulos[0].estatisticas.potencia.media,60);
 assert.equal(data.modulos[0].extremos.potencia.maximo.instanteMs,ini+600000);
 assert.equal(data.modulos[0].pontos.length,2);
 assert.equal(sqls.length,3);
 assert.match(sqls[0],/LEAD\(potencia\)/);
 assert.match(sqls[0],/SUM\(duracao\)/);
 assert.match(sqls[2],/GROUP BY faixa/);
 assert.ok(data.intervaloGraficoMs>=60000);
});

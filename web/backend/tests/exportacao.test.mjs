import {authorizedFetch} from "./auth-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const inicio=Date.parse("2026-09-01T03:00:00Z");
const to=inicio+2*3600000;
function requisicao(outros={}){
 const q=new URLSearchParams({inicioMs:inicio,fimMs:to,moduloId:"modulo-1",
   modo:"completo",resolucao:"5min",...outros});
 return new Request("https://tcc.example/api/exportar?"+q);
}
function banco(sqls){
 return{DB:{prepare(sql){
  sqls.push(sql);
  return{bind(...args){
   return{async all(){
    if(sql.includes("GROUP BY faixa"))
     return{results:[{faixa:0,quantidade:2,tensao:17.2,corrente:6.1,
      temperatura:39,potencia:104,simulado_min:1,simulado_max:1,
      origem_min:"demo",origem_max:"demo"}]};
    return{results:[
      {id:101,instante_ms:inicio,tensao:17,corrente:6,temperatura:40,
       potencia:102,simulado:0,origem:"esp32"},
      {id:102,instante_ms:inicio+1000,tensao:18,corrente:7,temperatura:41,
       potencia:126,simulado:0,origem:"esp32"}
    ]};
   }};
  }};
 }}};
}
test("modo 5 minutos retorna amostras agrupadas com cursor por tempo",async()=>{
 const sqls=[];
 const res=await authorizedFetch(worker,requisicao(),banco(sqls));
 assert.equal(res.status,200);
 const dados=await res.json();
 assert.equal(dados.resolucao,"5min");
 assert.equal(dados.pontos[0].quantidade,2);
 assert.equal(dados.pontos[0].instanteMs,inicio);
 assert.equal(dados.pontos[0].origem,"demo");
 assert.equal(dados.pontos[0].simulado,true);
 assert.equal(dados.proximo,null);
 assert.equal(sqls.length,1);
 assert.match(sqls[0],/AVG\(potencia\)/);
 assert.match(sqls[0],/GROUP BY faixa/);
});
test("modo geração só inclui leituras com potência positiva",async()=>{
 const sqls=[];
 const res=await authorizedFetch(worker,requisicao({modo:"geracao",resolucao:"1min"}),banco(sqls));
 assert.equal(res.status,200);
 assert.match(sqls[0],/AND potencia > 0/);
 assert.equal((await res.json()).modo,"geracao");
});
test("modo original usa cursor estável por id",async()=>{
 const sqls=[];
 const res=await authorizedFetch(worker,requisicao({resolucao:"original"}),banco(sqls));
 assert.equal(res.status,200);
 const dados=await res.json();
 assert.equal(dados.pontos[0].instanteMs,inicio);
 assert.equal(dados.pontos.length,2);
 assert.equal(dados.proximo,null);
 assert.match(sqls[0],/instante_ms = \? AND id > \?/);
 assert.match(sqls[0],/LIMIT 1001/);
});
test("valida datas, modos, granularidade e cursor",async()=>{
 const env=banco([]);
 for(const q of [
  {resolucao:"original",fimMs:inicio+2*86400000},
  {resolucao:"1min",fimMs:inicio+8*86400000},
  {resolucao:"5min",fimMs:inicio+32*86400000},
  {resolucao:"foo"},{modo:"foo"},{moduloId:"modulo-3"},
  {cursorMs:inicio+1},{resolucao:"original",cursorId:"-1"},
 ]){
  const res=await authorizedFetch(worker,requisicao(q),env);
  assert.equal(res.status,400,JSON.stringify(q));
 }
});

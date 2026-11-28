import {authorizedFetch} from "./auth-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const inicio=Date.parse("2026-09-17T03:00:00.000Z");
const fim=inicio+86400000;
const rota=(sufixo="")=>
 "https://example.workers.dev/api/analise/serie?inicioMs="+inicio+
 "&fimMs="+fim+"&modulos=modulo-1&caso="+sufixo;

function ambiente(chamadas){
 return {DB:{prepare(sql){
  chamadas.push(sql);
  return {bind(){
   return {
    async first(){
     if(sql.includes("COUNT(*) AS quantidade"))return{quantidade:0};
     return{quantidade:0,cobertura_ms:0,energia_wh:0,
      potencia_min:null,potencia_max:null,potencia_media:null,
      tensao_min:null,tensao_max:null,tensao_media:null,
      corrente_min:null,corrente_max:null,corrente_media:null,
      temperatura_min:null,temperatura_max:null,temperatura_media:null};
    },
    async all(){return{results:[]}}
   };
  }};
 }}};
}

test("mesma janela histórica reaproveita cache e evita novas leituras D1",async()=>{
 const chamadas=[], env=ambiente(chamadas);
 const req=()=>new Request(rota("sequencial"));
 const primeiro=await authorizedFetch(worker,req(),env);
 assert.equal(primeiro.status,200);
 assert.equal(chamadas.length,2);
 assert.equal((await primeiro.json()).modulos[0].quantidade,0);
 const segundo=await authorizedFetch(worker,req(),env);
 assert.equal(segundo.status,200);
 assert.equal(chamadas.length,2);
 assert.deepEqual(await segundo.json(),{...(await authorizedFetch(worker,req(),env).then(r=>r.json()))});
 assert.equal(chamadas.length,2);
});

test("requisições simultâneas da mesma janela compartilham consulta D1",async()=>{
 const chamadas=[],env=ambiente(chamadas);
 const [a,b,c]=await Promise.all(Array.from({length:3},()=>authorizedFetch(worker,new Request(rota("paralelo")),env)));
 for(const r of [a,b,c])assert.equal(r.status,200);
 assert.equal(chamadas.length,2);
});

test("janela diferente não usa resultado incorreto do cache",async()=>{
 const chamadas=[],env=ambiente(chamadas);
 const base=rota("janelas");
 assert.equal((await authorizedFetch(worker,new Request(base),env)).status,200);
 assert.equal((await authorizedFetch(worker,new Request(base.replace("fimMs="+fim,"fimMs="+(fim-3600000))),env)).status,200);
 assert.equal(chamadas.length,4);
});

test("resposta 400 não é armazenada como resultado válido",async()=>{
 const chamadas=[],env=ambiente(chamadas);
 const bad=rota("erro").replace("fimMs="+fim,"fimMs="+inicio);
 const r=await authorizedFetch(worker,new Request(bad),env);
 assert.equal(r.status,400);
 assert.equal((await authorizedFetch(worker,new Request(bad),env)).status,400);
 assert.equal(chamadas.length,0);
});

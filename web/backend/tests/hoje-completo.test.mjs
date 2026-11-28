import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {authorizedFetch} from "./auth-fixture.mjs";
import worker from "../src/index.js";
const base="https://tcc-solar-api.exemplo.workers.dev";
const inicio=Date.parse("2026-11-12T03:00:00Z");
const db = {
  queries: [],
  prepare(sql) {
    db.queries.push(sql);
    return {
      bind: (...args) => ({
        all: async () => {
          assert.match(sql,/WITH faixas AS/);
          assert.match(sql,/ROW_NUMBER\(\) OVER/);
          assert.match(sql,/AVG\(potencia\)/);
          assert.match(sql,/origem = 'esp32'/);
          assert.deepEqual(args,[inicio,inicio,"modulo-1",inicio,inicio+86400000]);
          return {results: [
            {faixa:120,quantidade:2,potencia:100,tensao:16,corrente:6.25,temperatura:49,
             original_ms:inicio+36000000+240000,original_potencia:90,original_tensao:15,
             original_corrente:6,original_temperatura:50,original_energia_wh:3.33,
             original_simulado:1,energia_sim_min:0,energia_sim_max:3.33,
             energia_real_min:null,energia_real_max:null},
            {faixa:121,quantidade:1,potencia:80,tensao:14,corrente:5.71,temperatura:48,
             original_ms:inicio+36300000+60000,original_potencia:80,original_tensao:14,
             original_corrente:5.71,original_temperatura:48,original_energia_wh:5,
             original_simulado:1,energia_sim_min:5,energia_sim_max:5,
             energia_real_min:null,energia_real_max:null}
          ]};
        }
      })
    };
  }
};
const env={DB:db};
const consultar=q=>authorizedFetch(worker,new Request(base+"/api/leituras-dia?"+q),env);

test("dia completo recupera faixas, medias e ultima leitura original",async()=>{
  const r=await consultar("moduloId=modulo-1&dia=2026-11-12");
  assert.equal(r.status,200);
  const o=await r.json();
  assert.equal(o.intervaloMin,5);
  assert.equal(o.quantidade,3);
  assert.equal(o.pontos.length,2);
  assert.equal(o.pontos[0].timestamp,"2026-11-12T13:00:00.000Z");
  assert.equal(o.pontos[0].potencia,100);
  assert.equal(o.pontos[0].original.potencia,90);
  assert.equal(o.ultima.potencia,80);
  assert.equal(o.energiaDiaWh,5);
  assert.equal(o.energiaInicial["1"],0);
  assert.equal(o.energiaFinal["1"],5);
  assert.equal(o.energiaInicial["0"],null);
  assert.doesNotMatch(db.queries.at(-1),/LIMIT 200/);
});
test("dia completo rejeita parametros invalidos sem consultar o banco",async()=>{
  const antes=db.queries.length;
  for(const q of [
    "moduloId=invalido&dia=2026-11-12",
    "moduloId=modulo-1&dia=2026-02-30",
    "moduloId=modulo-1&dia=2026-11-12&dia=2026-11-13"
  ])assert.equal((await consultar(q)).status,400);
  assert.equal(db.queries.length,antes);
});
test("frontend usa medias para graficos e dados originais para indicadores",()=>{
  const dir=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
  const app=readFileSync(join(dir,"app.js"),"utf8");
  const html=readFileSync(join(dir,"modulo.html"),"utf8");
  assert.match(app,/ATUALIZAR_SERIE_DIA_MS = 300000/);
  assert.match(app,/api\/leituras-dia\?moduloId=/);
  assert.match(app,/fonte=esp32&limite=1/);
  assert.doesNotMatch(app,/fonte=esp32&limite=200/);
  assert.match(app,/faixa\?\.original/);
  assert.match(app,/estado\.energiaDiaWh/);
  assert.match(app,/const interrupcao =/);
  assert.match(html,/Gráficos: médias de 5 min/);
});

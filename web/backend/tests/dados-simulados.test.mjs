import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {authorizedFetch} from "./auth-fixture.mjs";
import worker from "../src/index.js";

const base="https://tcc-solar-api.exemplo.workers.dev";
const inicio=Date.parse("2026-11-12T03:00:00.000Z");
const consultas=[];
const DB={
  prepare(sql){
    consultas.push(sql);
    return {bind(...args){
      return {async all(){
        assert.match(sql,/FROM leituras WHERE modulo_id = \? AND origem = 'esp32'/);
        assert.match(sql,/AVG\(potencia\)/);
        assert.ok(["modulo-1","modulo-2"].includes(args[2]));
        assert.deepEqual(args,[inicio,inicio,args[2],inicio,inicio+86400000]);
        const filtro=sql.includes("AND simulado = 1");
        const modulo=args[2];
        return {results:[{
          faixa:120, quantidade:filtro?2:3,
          potencia:modulo==="modulo-1"?100:75,
          tensao:17,corrente:5.8,temperatura:43,
          original_ms:inicio+120*300000+120000,
          original_potencia:modulo==="modulo-1"?98:73,
          original_tensao:16.7,original_corrente:5.6,original_temperatura:44,
          original_energia_wh:15.5,original_simulado:filtro?1:0,
          energia_sim_min:10,energia_sim_max:15.5,
          energia_real_min:filtro?null:0,energia_real_max:filtro?null:1
        }]};
      }};
    }};
  }
};
const fetchDia=(query)=>authorizedFetch(worker,new Request(base+"/api/leituras-dia?"+query),{DB});

test("novo modo filtra somente medições simuladas enviadas pela ESP32",async()=>{
  const r=await fetchDia("moduloId=modulo-1&dia=2026-11-12&simulado=1");
  assert.equal(r.status,200);
  const o=await r.json();
  assert.match(consultas.at(-1),/origem = 'esp32' AND simulado = 1/);
  assert.doesNotMatch(consultas.at(-1),/lea_blocos/);
  assert.equal(o.intervaloMin,5);
  assert.equal(o.quantidade,2);
  assert.equal(o.pontos[0].original.simulado,true);
  assert.equal(o.pontos[0].original.potencia,98);
  assert.equal(o.pontos[0].potencia,100);
  assert.equal(o.energiaDiaWh,5.5);
  assert.equal(o.ultima.potencia,98);
});

test("os dois módulos podem consultar os próprios registros do mesmo dia",async()=>{
  const r=await fetchDia("moduloId=modulo-2&dia=2026-11-12&simulado=1");
  assert.equal(r.status,200);
  const o=await r.json();
  assert.equal(o.moduloId,"modulo-2");
  assert.equal(o.pontos[0].potencia,75);
  assert.equal(o.pontos[0].original.potencia,73);
});

test("consulta de Hoje conserva o comportamento anterior, sem filtro de simulação",async()=>{
  const r=await fetchDia("moduloId=modulo-1&dia=2026-11-12");
  assert.equal(r.status,200);
  assert.doesNotMatch(consultas.at(-1),/AND simulado = 1/);
  const o=await r.json();
  assert.equal(o.quantidade,3);
  assert.equal(o.ultima.simulado,false);
});

test("valida o parâmetro de simulação antes de consultar o banco",async()=>{
  const antes=consultas.length;
  for(const q of [
    "moduloId=modulo-1&dia=2026-11-12&simulado=0",
    "moduloId=modulo-1&dia=2026-11-12&simulado=abc",
    "moduloId=modulo-1&dia=2026-11-12&simulado=1&simulado=1"
  ])assert.equal((await fetchDia(q)).status,400);
  assert.equal(consultas.length,antes);
});

test("a interface oferece Hoje, LEA e Simulados com calendários independentes",()=>{
  const dir=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
  const html=readFileSync(join(dir,"medidas.html"),"utf8");
  const js=readFileSync(join(dir,"app.js"),"utf8");
  assert.match(html,/<option value="hoje"/);
  assert.match(html,/<option value="escolher">Dados experimentais \(LEA\)<\/option>/);
  assert.match(html,/<option value="simulados">Dados simulados<\/option>/);
  assert.match(js,/min: "2026-01-01", max: "2026-06-30"/);
  assert.match(js,/min: "2026-11-12", max: "2026-11-20"/);
  assert.match(js,/const datasPorFonte =/);
  assert.match(js,/function configurarCalendario\(\)/);
  assert.match(js,/simulado=1/);
  assert.match(js,/fonte=lea&limite=3000/);
  assert.match(js,/TCCLea\.agruparPorCincoMinutos\(dados\)/);
  assert.match(js,/simuladoHistorico \? faixa\?\.original : faixa/);
  assert.match(js,/estado\.energiaDiaWh = dados\.energiaDiaWh/);
  assert.match(js,/versao !== versaoConsulta \|\| seletorDia.value !== modo/);
});

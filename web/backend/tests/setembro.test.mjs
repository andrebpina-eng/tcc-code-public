import test from "node:test";
import assert from "node:assert/strict";
import {gerarSetembro,gerarSQL} from "../scripts/gerar-setembro-2026.mjs";
const itens=gerarSetembro();
test("dois módulos e 30 dias, intervalo de 10 minutos",()=>{
  assert.equal(itens.length,8640);
  assert.equal(itens[0].timestamp,"2026-09-01T03:00:00.000Z");
  assert.equal(itens.at(-1).timestamp,"2026-10-01T02:50:00.000Z");
});
test("valores plausíveis e potência fisicamente coerente",()=>{
 for(const r of itens){
  assert.ok(r.potencia>=0&&r.potencia<=150);
  assert.ok(r.corrente>=0&&r.corrente<=8.2);
  assert.ok(r.tensao>=0&&r.tensao<=22);
  assert.ok(r.temperatura>=18&&r.temperatura<=58);
  assert.ok(Math.abs(r.potencia-r.tensao*r.corrente)<0.0002);
  assert.equal(r.origem,"demo");
 }
});
test("energia cumulativa por módulo monotônica",()=>{
 for(const id of ["modulo-1","modulo-2"]){
  const rs=itens.filter(r=>r.modulo_id===id);
  assert.ok(rs.at(-1).energia_wh>10000&&rs.at(-1).energia_wh<35000);
  assert.ok(rs.every((r,i)=>!i||r.energia_wh>=rs[i-1].energia_wh));
  assert.ok(rs.some(r=>r.potencia===0));
 }
});
test("SQL idempotente sem remoções",()=>{
 const sql=gerarSQL(itens);
 assert.equal((sql.match(/INSERT INTO leituras/g)||[]).length,8640);
 assert.ok(sql.includes("WHERE NOT EXISTS"));
 assert.ok(!/\bDELETE\b|\bDROP\b|\bTRUNCATE\b/i.test(sql));
});

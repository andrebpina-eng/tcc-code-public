import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";

const backend=join(dirname(fileURLToPath(import.meta.url)),"..");
const frontend=join(backend,"..","frontend");
const read=(root,path)=>readFileSync(join(root,path),"utf8");

test("interface mostra Módulo 1 e Módulo 2 em vez dos rótulos antigos",()=>{
  const html=read(frontend,"analise-hist.html");
  assert.match(html,/> Módulo 1</);
  assert.match(html,/> Módulo 2</);
  assert.doesNotMatch(html,/Painel [12]/i);
  const analise=read(frontend,"analise-hist.js");
  const exportacao=read(frontend,"exportacao.js");
  for(const js of [analise,exportacao]){
    assert.match(js,/"modulo-1":"Módulo 1"/);
    assert.match(js,/"modulo-2":"Módulo 2"/);
  }
});
test("template e fotos renomeados são referenciados pelo dashboard",()=>{
  const app=read(frontend,"app.js");
  assert.match(app,/fetch\("\.\/modulo\.html"\)/);
  assert.match(app,/images\/modulo-/);
  assert.ok(existsSync(join(frontend,"modulo.html")));
  assert.ok(existsSync(join(frontend,"images","modulo-1.jpg")));
  assert.ok(existsSync(join(frontend,"images","modulo-2.jpg")));
});
test("API e migração usam modulo_id sem perder os dados históricos",()=>{
  const worker=read(backend,"src/index.js");
  const sql=read(backend,"migrations/0004_renomear_modulos.sql");
  assert.match(worker,/moduloId/);
  assert.match(worker,/modulo_id/);
  assert.match(sql,/CREATE TABLE leituras_modulos/);
  assert.match(sql,/CASE painel_id/);
  assert.match(sql,/WHEN 'painel-1' THEN 'modulo-1'/);
  assert.match(sql,/WHEN 'painel-2' THEN 'modulo-2'/);
  assert.match(sql,/INSERT INTO leituras_modulos/);
  assert.match(sql,/ALTER TABLE leituras_modulos RENAME TO leituras/);
  assert.doesNotMatch(sql,/DELETE FROM leituras/);
});

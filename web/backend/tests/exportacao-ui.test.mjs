import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
const raiz=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const load=f=>readFileSync(join(raiz,f),"utf8");
test("seção de exportação aparece após gráficos, somente após análise",()=>{
 const html=load("analise-hist.html"),js=load("analise-hist.js");
 assert.ok(html.indexOf('id="secao-exportacao"')>html.indexOf('id="secao-evolucao"'));
 assert.match(html,/id="secao-exportacao"[^>]+hidden/);
 for(const f of ["xlsx","csv","txt"])assert.ok(html.includes('value="'+f+'"'));
 for(const f of ["5min","1min","original"])assert.ok(html.includes('value="'+f+'"'));
 assert.match(html,/exportacao\.js/);
 assert.match(js,/prepararExportacao\(dados\)/);
 assert.match(js,/carregarExportacao\(/);
 assert.match(js,/exportacaoCache/);
 assert.match(js,/api\/exportar/);
});

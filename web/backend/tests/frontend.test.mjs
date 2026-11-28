import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join,dirname} from "node:path";
const frontend=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const read=f=>readFileSync(join(frontend,f),"utf8");
test("index redireciona para Login e navbar liga as duas páginas",()=>{
 const home=read("index.html"),med=read("medidas.html"),ana=read("analise-hist.html");
 assert.match(home,/login\.html/);
 for(const p of [med,ana]) {
  assert.match(p,/class="navegacao"/);
  assert.match(p,/href="\.\/medidas\.html"/);
  assert.match(p,/href="\.\/analise-hist\.html"/);
 }
});
test("página histórica inclui seleção de módulos, datas, horas e quatro gráficos",()=>{
 const html=read("analise-hist.html"),js=read("analise-hist.js");
 for(const s of ["data-inicial","data-final","hora-inicial","hora-final","chart-potencia",
   "chart-tensao","chart-corrente","chart-temperatura"])assert.ok(html.includes(s));
 assert.match(js,/api\/analise/);
 assert.match(js,/extremos/);
 assert.match(js,/estatisticas/);
});

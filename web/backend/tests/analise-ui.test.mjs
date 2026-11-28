import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
const raiz=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const ler=arquivo=>readFileSync(join(raiz,arquivo),"utf8");
test("análise inicia sem datas e com resultados ocultos",()=>{
 const html=ler("analise-hist.html"),js=ler("analise-hist.js");
 assert.match(html,/id="data-inicial" type="date" min="2026-01-01" max="2026-06-30" required/);
 assert.match(html,/id="data-final" type="date" min="2026-01-01" max="2026-06-30" required/);
 assert.match(html,/id="secao-resumo"[^>]*hidden/);
 assert.match(html,/id="secao-evolucao"[^>]*hidden/);
 assert.doesNotMatch(js,/\/\/.*\n\s*analisar\(\);\s*$/);
});
test("calendário permanente, quatro controles de zoom e resumo compacto",()=>{
 const html=ler("analise-hist.html"),js=ler("analise-hist.js"),css=ler("analise-hist.css");
 assert.match(html,/id="cal-dias"/);
 assert.equal((html.match(/type="range"/g)||[]).length,4);
 assert.match(css,/\.resumo-corpo/);
 assert.match(css,/\.resumos-extra/);
 assert.match(js,/estatistica\("Máxima"/);
 assert.match(js,/estatistica\("Mínima"/);
 assert.match(js,/api\/analise\/serie/);
 assert.match(js,/pointermove/);
 assert.match(js,/setPointerCapture/);
 assert.match(js,/média da faixa/);
 assert.match(js,/Máxima original/);
});

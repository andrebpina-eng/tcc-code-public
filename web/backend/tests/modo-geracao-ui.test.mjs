import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
const root=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const ler=x=>readFileSync(join(root,x),"utf8");

test("radio buttons permitem Módulo 1, Módulo 2 ou Ambos",()=>{
 const html=ler("analise-hist.html");
 assert.equal((html.match(/type="radio" name="modulo"/g)||[]).length,3);
 assert.match(html,/name="modulo" value="ambos" checked/);
 assert.doesNotMatch(html,/type="checkbox" name="modulo"/);
 const js=ler("analise-hist.js");
 assert.match(js,/form\.elements\.modulo\.value/);
 assert.match(js,/escolha==="ambos"/);
});

test("seletora aparece abaixo do calendário e atualiza análises e zoom",()=>{
 const html=ler("analise-hist.html");
 const start=html.indexOf('id="cal-orientacao"');
 const filtro=html.indexOf('class="filtro-geracao"');
 const resumo=html.indexOf('id="resumos"');
 assert.ok(start>=0&&start<filtro&&filtro<resumo);
 assert.match(html,/id="modo-completo" value="completo" checked/);
 assert.match(html,/id="modo-geracao" value="geracao"/);
 assert.match(html,/Apenas período de geração desconsidera as leituras sem geração/);
 const js=ler("analise-hist.js");
 assert.match(js,/modoSelecionado\(\)/);
 assert.match(js,/buscarHistorico\("\/api\/analise".*filtro\.modo\)/);
 assert.match(js,/analise\.modo\|\|"completo"/);
 assert.match(js,/input\[name="modo-analise"\]/);
 assert.match(js,/rota,modo,inicio,fim/);
});

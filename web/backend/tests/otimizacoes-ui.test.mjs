import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
const root=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const ler=n=>readFileSync(join(root,n),"utf8");

test("zoom espera 750ms, compartilha chamadas e reaproveita séries históricas",()=>{
 const js=ler("analise-hist.js");
 assert.match(js,/setTimeout\(\(\)=>consultarJanela\(chave\),750\)/);
 assert.match(js,/consultasPendentes\.has\(chave\)/);
 assert.match(js,/guardarHistorico\(/);
 assert.match(js,/cacheHistorico\.size>CACHE_MAX/);
 assert.match(js,/buscarHistorico\("\/api\/analise\/serie"/);
 assert.match(js,/chaveHistorica\("\/api\/analise\/serie"/);
 assert.match(js,/st\.inicio!==inicioAnterior\|\|st\.fim!==fimAnterior/);
});

test("Medidas pausa polling em aba oculta e atualiza quando voltar",()=>{
 const js=ler("app.js");
 assert.match(js,/visibilitychange/);
 assert.match(js,/clearInterval\(statusTimer\)/);
 assert.match(js,/clearInterval\(hojeTimer\)/);
 assert.match(js,/document\.hidden\s*\|\|\s*seletorDia/);
 assert.match(js,/else atualizarHoje\(\)/);
 assert.match(js,/requisicoesPendentes\.has\(rota\)/);
});

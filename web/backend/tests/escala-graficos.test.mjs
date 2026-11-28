import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
const frontend=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const ler=f=>readFileSync(join(frontend,f),"utf8");
const sandbox={window:{}};
runInNewContext(ler("escala-graficos.js"),sandbox);
const calcular=sandbox.window.TCCEscala.calcular;
const amostras=(chave,valores)=>valores.map(v=>({[chave]:v}));

test("potencia de ate 75 W utiliza eixo vertical de 0 a 100 W",()=>{
 const eixo=calcular(amostras("potencia",[0,12,55,75]),"potencia",150);
 assert.equal(eixo.min,0);assert.equal(eixo.max,100);assert.equal(eixo.passo,25);
});

test("escalas individuais cobrem os valores medidos, sem cortar picos",()=>{
 for(const [campo,valores,padrao] of [
  ["potencia",[0,10,75,193],150],["tensao",[0,8,19.5],25],
  ["corrente",[0,2,3.9],9],["temperatura",[19,20,53],65]
 ]){
  const eixo=calcular(amostras(campo,valores),campo,padrao);
  assert.ok(eixo.max>eixo.min,campo);
  assert.ok(Math.min(...valores)>=eixo.min-1e-9,campo);
  assert.ok(Math.max(...valores)<=eixo.max+1e-9,campo);
 }
});

test("temperatura aproveita o minimo observado e corrente negativa permanece visivel",()=>{
 const t=calcular(amostras("temperatura",[20,33,53]),"temperatura",65);
 assert.ok(t.min>0&&t.max>=53);
 const i=calcular(amostras("corrente",[-0.078,0,3.8]),"corrente",9);
 assert.ok(i.min<-.078&&i.max>3.8);
});

test("sem dados ou com todos os valores zero, conserva a escala padrao",()=>{
 assert.equal(calcular([],"potencia",150).max,150);
 assert.equal(calcular(amostras("corrente",[0,0]),"corrente",9).max,9);
});

test("so adapta a exibicao; a fonte e o calculo de energia nao mudam",()=>{
 const valores=amostras("potencia",[0,19,75]),antes=JSON.stringify(valores);
 calcular(valores,"potencia",150);
 assert.equal(JSON.stringify(valores),antes);
 const html=ler("medidas.html"),app=ler("app.js");
 assert.match(html,/src="\.\/escala-graficos\.js"/);
 assert.ok(html.indexOf("escala-graficos.js")<html.indexOf('src="app.js"'));
 assert.match(app,/TCCEscala\.calcular\(estado\.leituras, campo\.chave, campo\.max\)/);
 assert.match(app,/yPonto\(r\[campo\.chave\], escala,g\)/);
});

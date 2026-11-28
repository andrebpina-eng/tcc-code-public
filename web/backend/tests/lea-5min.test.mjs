// Amostras inteiramente construidas para testes; nao representam dados do LEA.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join, dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {runInNewContext} from "node:vm";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "frontend");
const ler = arquivo => readFileSync(join(frontend, arquivo), "utf8");
const sandbox = {window: {}};
runInNewContext(ler("lea-5min.js"), sandbox);
const agrupar = sandbox.window.TCCLea.agruparPorCincoMinutos;

const amostra = (timestamp, potencia, tensao, corrente, temperatura, energiaWh) => ({
  moduloId: "modulo-1", timestamp, potencia, tensao, corrente,
  temperatura, energiaWh, simulado: false, origem: "lea"
});

test("agrupa leituras do LEA por faixas de cinco minutos e calcula medias das quatro grandezas", () => {
  const a = amostra("2026-03-15T14:06:02Z", 81.23456, 20, 2, 30, 1);
  const b = amostra("2026-03-15T14:08:49Z", 20, 10, 4, 34, 2);
  const c = amostra("2026-03-15T14:10:01Z", 50, 15, 3, 33, 3);
  const antes = JSON.stringify([b,c,a]);
  const dados = agrupar([b,c,a]);
  assert.equal(dados.length, 2);
  assert.equal(dados[0].timestamp, "2026-03-15T14:05:00.000Z");
  assert.equal(dados[0].quantidade, 2);
  assert.equal(dados[0].potencia, (81.23456 + 20) / 2);
  assert.equal(dados[0].tensao, 15);
  assert.equal(dados[0].corrente, 3);
  assert.equal(dados[0].temperatura, 32);
  assert.equal(dados[0].energiaWhInicial, 1);
  assert.equal(dados[0].energiaWh, 2);
  assert.equal(dados[0].simulado, false);
  assert.equal(dados[0].origem, "lea");
  assert.equal(dados[1].timestamp, "2026-03-15T14:10:00.000Z");
  assert.equal(dados[1].quantidade, 1);
  assert.equal(JSON.stringify([b,c,a]), antes, "original nao pode ser alterado");
});

test("nao recalcula potencia a partir de tensao e corrente e preserva negativos", () => {
  const dados = agrupar([
    amostra("2026-01-01T03:01:29Z", 88, 20, -0.04, 30, 0),
    amostra("2026-01-01T03:01:59Z", 88, 20, -0.02, 31, 1)
  ]);
  assert.equal(dados[0].potencia, 88);
  assert.equal(dados[0].corrente, -0.03);
});

test("nao inventa dados para intervalos de cinco minutos vazios", () => {
  assert.equal(agrupar([]).length, 0);
  const dados = agrupar([
    amostra("2026-01-01T03:00:59Z", 0, 0, 0, 20, 0),
    amostra("2026-01-01T03:10:00Z", 0, 0, 0, 20, 0)
  ]);
  assert.equal(dados.length, 2);
});

test("interface chama media por cinco minutos apenas ao consultar os dados LEA", () => {
  const app = ler("app.js"), html = ler("medidas.html"), css = ler("style.css");
  assert.match(app, /TCCLea\.agruparPorCincoMinutos\(dados\)/);
  assert.match(app, /opcao\.textContent = hoje \? horarioExato\(r\.timestamp\) : horario\(r\.timestamp\)/);
  assert.match(html, /src="\.\/lea-5min\.js"/);
  assert.match(html, /Período disponível: 01\/01\/2026 - 30\/06\/2026/);
  assert.doesNotMatch(html, /\* Período disponível/);
  assert.match(app, /média 5 min/);
  assert.match(app, /TCCEscala\.calcular\(estado\.leituras, campo\.chave, campo\.max\)/);
  assert.match(html, /src="\.\/escala-graficos\.js"/);
  assert.match(css, /\.campo-hora\{color:#eaf2ff/);
});

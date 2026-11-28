import test from 'node:test';
import assert from 'node:assert/strict';
import { gerarLeituras, gerarSQL } from '../scripts/gerar-demo.mjs';

const agora = new Date('2026-10-12T21:45:00.000Z'); // 18:45 em Fortaleza
const leituras = gerarLeituras({ agora, dias: 3 });

test('gera somente registros passados para dois módulos', () => {
  assert.equal(leituras.length, 2 * (2 * 144 + 113));
  assert.deepEqual([...new Set(leituras.map(r => r.modulo_id))], ['modulo-1', 'modulo-2']);
  assert.ok(leituras.every(r => r.instante_ms <= agora.getTime() && r.simulado === 1));
});

test('observa limites da placa e cálculo da potência', () => {
  for (const r of leituras) {
    assert.ok(r.tensao >= 0 && r.tensao <= 22.3, 'tensão fora do datasheet');
    assert.ok(r.corrente >= 0 && r.corrente <= 8.3, 'corrente acima do ponto nominal');
    assert.ok(r.potencia >= 0 && r.potencia <= 150, 'potência acima da nominal');
    assert.ok(r.temperatura >= -40 && r.temperatura <= 85, 'temperatura fora de operação');
    assert.ok(Math.abs(r.tensao * r.corrente - r.potencia) < 0.011);
  }
});

test('energia acumulada cresce, madrugada não produz energia', () => {
  for (const id of ['modulo-1', 'modulo-2']) {
    const dados = leituras.filter(r => r.modulo_id === id);
    assert.ok(dados.at(-1).energia_wh > 1000);
    for (let i = 1; i < dados.length; i++) assert.ok(dados[i].energia_wh >= dados[i-1].energia_wh);
    const madrugada = dados.filter(r => {
      const h = new Date(r.instante_ms - 3 * 3600000).getUTCHours();
      return h >= 19 || h < 6;
    });
    assert.ok(madrugada.every(r => r.potencia === 0 && r.corrente === 0));
  }
});

test('SQL é explicitamente simulado, sem operações destrutivas', () => {
  const sql = gerarSQL(leituras);
  assert.equal((sql.match(/INSERT INTO leituras/g) || []).length, leituras.length);
  assert.ok(sql.includes('NOT EXISTS'));
  assert.ok(!/\bDELETE\b|\bDROP\b|\bTRUNCATE\b/i.test(sql));
  assert.ok(sql.includes('simulado=1'));
});

test('rejeita intervalos inválidos', () => {
  assert.throws(() => gerarLeituras({dias:0}));
  assert.throws(() => gerarLeituras({dias:8}));
});

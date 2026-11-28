// Amostras inteiramente construidas para testes; nao representam dados do LEA.
import test from 'node:test';
import assert from 'node:assert/strict';
import {analisarLea,historicoLea,exportarLea} from '../src/lea.js';
const inicio=Date.parse('2026-03-03T03:00:00Z'),fim=inicio+86400000;
const base='https://example.org';
const env={DB:{prepare(sql){return {bind(...args){return {
  async all(){
    if(sql.includes('dados_json'))return {results:[{ms:inicio+1000,temperatura1:40.2,temperatura2:41.1,corrente1:-0.02,corrente2:2.8,tensao1:20.1,tensao2:19.5,potencia1:81.23456,potencia2:50}]};
    return {results:[{instante_ms:inicio,quantidade:1,potencia:81.23456,tensao:20.1,corrente:-0.02,temperatura:40.2}]};
  },
  async first(){
    if(sql.includes('MIN(CASE'))return {
      potencia_min_ms:inicio+1000,potencia_max_ms:inicio+1000,
      tensao_min_ms:inicio+1000,tensao_max_ms:inicio+1000,
      corrente_min_ms:inicio+1000,corrente_max_ms:inicio+1000,
      temperatura_min_ms:inicio+1000,temperatura_max_ms:inicio+1000};
    return {
      quantidade:1,cobertura:0,
      potencia_min:81.23456,potencia_max:81.23456,potencia_sum:81.23456,potencia_weighted:0,
      tensao_min:20.1,tensao_max:20.1,tensao_sum:20.1,tensao_weighted:0,
      corrente_min:-0.02,corrente_max:-0.02,corrente_sum:-0.02,corrente_weighted:0,
      temperatura_min:40.2,temperatura_max:40.2,temperatura_sum:40.2,temperatura_weighted:0};
  }
};}}}}};

test('historico LEA preserva potencia original e corrente negativa',async()=>{
 const r=await historicoLea(new URL(base+'/api/leituras?moduloId=modulo-1&fonte=lea&dia=2026-03-03'),env);
 assert.equal(r.status,200);const x=(await r.json())[0];
 assert.equal(x.potencia,81.23456);assert.equal(x.corrente,-0.02);
 assert.equal(x.origem,'lea');assert.equal(x.simulado,false);
 assert.equal(x.energiaWh,0);
});

test('analise LEA usa faixas e nao recalcula potencia',async()=>{
 const r=await analisarLea(new URL(base+'/api/analise?inicioMs='+inicio+'&fimMs='+fim+'&modulos=modulo-1&modo=completo'),env);
 assert.equal(r.status,200);const d=await r.json();
 assert.equal(d.modulos[0].estatisticas.potencia.maximo,81.23456);
 assert.equal(d.modulos[0].estatisticas.corrente.minimo,-0.02);
 assert.equal(d.modulos[0].pontos.length,1);
});

test('LEA rejeita datas de fora do intervalo autorizado',async()=>{
 const r=await analisarLea(new URL(base+'/api/analise?inicioMs='+Date.parse('2026-09-01T03:00:00Z')+'&fimMs='+Date.parse('2026-09-02T03:00:00Z')+'&modulos=modulo-1'),env);
 assert.equal(r.status,400);
});

test('exportacao original mantem a potencia medida',async()=>{
 const r=await exportarLea(new URL(base+'/api/exportar?inicioMs='+inicio+'&fimMs='+fim+'&moduloId=modulo-1&resolucao=original'),env);
 assert.equal(r.status,200);const d=await r.json();assert.equal(d.pontos[0].potencia,81.23456);
 assert.equal(d.pontos[0].origem,'lea');assert.equal(d.proximo,null);
});

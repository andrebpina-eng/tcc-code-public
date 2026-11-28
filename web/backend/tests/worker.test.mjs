import {authorizedFetch} from "./auth-fixture.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

// D1 simulado em memória. Valida o contrato HTTP e os filtros.
function dbFake() {
  const rows = [];
  let nextId = 1;
  return {
    rows,
    prepare(sql) {
      return {
        async all() {
          assert.match(sql, /SELECT DISTINCT date/);
          const dias = [...new Set(rows.filter(r=>r.origem==='demo' && r.simulado===1)
            .map(r => new Date(r.instante_ms - 3 * 3600000).toISOString().slice(0,10)))];
          return {results: dias.sort().reverse().slice(0,3).map(dia => ({dia}))};
        },
        bind(...args) {
          return {
            async first() {
              const id=args[0];
              let lista = rows.filter(r=>r.modulo_id===id);
              if(sql.includes("AND simulado = ?")) lista=lista.filter(r=>r.simulado===args[1]);
              if(sql.includes("AND origem = 'esp32'"))
                lista=lista.filter(r=>r.origem==='esp32');
              if(sql.includes("AND instante_ms >= ?"))
                lista=lista.filter(r=>r.instante_ms >= args.at(-1));
              return lista.sort((a,b)=>b.instante_ms-a.instante_ms||b.id-a.id)[0]??null;
            },
            async all() {
              let pos=1;
              let lista=rows.filter(r=>r.modulo_id===args[0]);
              if(sql.includes('instante_ms >= ?')) {
                const inicio=args[pos++],fim=args[pos++];
                lista=lista.filter(r=>r.instante_ms>=inicio&&r.instante_ms<fim);
              }
              if(sql.includes("AND origem = ?")) {
                const origem=args[pos++];
                lista=lista.filter(r=>r.origem===origem);
              }
              return {results:lista.sort((a,b)=>b.instante_ms-a.instante_ms||b.id-a.id)
                .slice(0,args[pos])};
            },
            async run() {
              assert.match(sql,/INSERT INTO leituras/);
              const [modulo_id,timestamp,instante_ms,tensao,corrente,temperatura,
                     potencia,energia_wh,simulado]=args;
              const id=nextId++;
              rows.push({id,modulo_id,timestamp,instante_ms,tensao,corrente,temperatura,
                         potencia,energia_wh,simulado,origem:'esp32'});
              return {meta:{last_row_id:id}};
            }
          };
        }
      };
    }
  };
}
const env = { DB: dbFake(), PANEL_1_TOKEN: 'segredo-grande-1', PANEL_2_TOKEN: 'segredo-grande-2' };
const base = 'https://tcc-solar-api.exemplo.workers.dev';
async function chamar(path, method = 'GET', dados, token, ambiente = env) {
  return authorizedFetch(worker,new Request(base + path, {
    method,
    headers: { ...(dados ? { 'Content-Type': 'application/json' } : {}),
               ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(dados ? { body: JSON.stringify(dados) } : {})
  }), ambiente);
}
const leitura = { moduloId: 'modulo-1', tensao: 17.8, corrente: 7.5, temperatura: 43.5, simulado: true };
test('saúde e CORS', async () => {
  const r = await chamar('/api/saude');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  assert.deepEqual(await r.json(), { ok: true, servico: 'tcc-solar-api' });
});
test('escrita sem token é rejeitada', async () => {
  const r = await chamar('/api/leituras', 'POST', leitura);
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  assert.equal(env.DB.rows.length, 0);
});
test('token de outro modulo é rejeitado', async () => {
  assert.equal((await chamar('/api/leituras','POST',leitura,env.PANEL_2_TOKEN)).status, 401);
});
test('leitura inválida é rejeitada', async () => {
  assert.equal((await chamar('/api/leituras','POST',{...leitura,corrente:-1},env.PANEL_1_TOKEN)).status,400);
  assert.equal((await chamar('/api/leituras?moduloId=outro')).status,400);
});
test('POST calcula potência e GET retorna histórico', async () => {
  const r = await chamar('/api/leituras','POST',leitura,env.PANEL_1_TOKEN);
  assert.equal(r.status,201);
  const salvo = await r.json();
  assert.equal(salvo.potencia,133.5);
  assert.equal(salvo.energiaWh,0);
  const resumo = await (await chamar('/api/resumo')).json();
  assert.equal(resumo.length,1);
  const hist = await (await chamar('/api/leituras?moduloId=modulo-1&limite=10')).json();
  assert.equal(hist.length,1);
  assert.equal(hist[0].simulado,true);
});

test('histórico filtra por dia de Fortaleza e valida datas', async () => {
  const dia = new Date(Date.now() - 3 * 3600000).toISOString().slice(0,10);
  const r = await chamar('/api/leituras?moduloId=modulo-1&dia=' + dia + '&limite=200');
  assert.equal(r.status, 200);
  const leituras = await r.json();
  assert.ok(leituras.length >= 1);
  assert.equal((await chamar('/api/leituras?moduloId=modulo-1&dia=2026-02-30')).status, 400);
  assert.equal((await chamar('/api/leituras?moduloId=modulo-1&limite=201')).status, 400);
});
test('importação retroativa não substitui a leitura mais recente', async () => {
  const maisRecente = env.DB.rows.find(r => r.modulo_id === 'modulo-1');
  env.DB.rows.push({ ...maisRecente, id: 99999,
    instante_ms: maisRecente.instante_ms - 86400000,
    timestamp: new Date(maisRecente.instante_ms - 86400000).toISOString()
  });
  const resumo = await (await chamar('/api/resumo')).json();
  assert.equal(resumo[0].timestamp, maisRecente.timestamp);
  const historico = await (await chamar('/api/leituras?moduloId=modulo-1&limite=10')).json();
  assert.ok(Date.parse(historico.at(-1).timestamp) >= Date.parse(historico[0].timestamp));
});

test('status online exige leitura recebida por POST, não seed SQL', async () => {
  // Só os POSTs identificados como esp32 podem marcar a placa online.
  env.DB.rows.push({
    id: 3000, modulo_id: 'modulo-2', timestamp: new Date().toISOString(),
    instante_ms: Date.now(), tensao: 17, corrente: 7, temperatura: 30,
    potencia: 119, energia_wh: 1, simulado: 1, origem: 'demo'
  });
  const estados = await (await chamar('/api/status')).json();
  assert.equal(estados.find(x=>x.moduloId==='modulo-1').online,true);
  assert.equal(estados.find(x=>x.moduloId==='modulo-2').online,false);
});

test('dias simulados vêm dos dados históricos do D1', async () => {
  const dias = await (await chamar('/api/dias-simulados')).json();
  assert.deepEqual(dias.dias, [new Date(Date.now()-3*3600000).toISOString().slice(0,10)]);
});

test('histórico pode filtrar apenas medições importadas', async () => {
  const dia = new Date(Date.now()-3*3600000).toISOString().slice(0,10);
  const r = await chamar('/api/leituras?moduloId=modulo-2&dia='+dia+'&fonte=demo');
  const dados = await r.json();
  assert.ok(dados.length>0);
  assert.ok(dados.every(x=>x.moduloId==='modulo-2'));
  assert.equal((await chamar('/api/leituras?moduloId=modulo-1&fonte=qualquer')).status,400);
});

test('energia simulada da ESP32 nao herda o acumulado historico demo', async () => {
  const ambiente = {
    DB: dbFake(), PANEL_1_TOKEN: 'token-modulo-1', PANEL_2_TOKEN: 'token-modulo-2'
  };
  ambiente.DB.rows.push({
    id: 9001, modulo_id: 'modulo-1', origem: 'demo', simulado: 1,
    instante_ms: Date.now() - 3600000, potencia: 150, energia_wh: 2474.85,
    tensao: 18, corrente: 8, temperatura: 48
  });
  const resposta = await chamar('/api/leituras', 'POST',
    leitura, ambiente.PANEL_1_TOKEN, ambiente);
  assert.equal(resposta.status, 201);
  const salvo = await resposta.json();
  assert.equal(salvo.energiaWh, 0);
  assert.equal(salvo.potencia, 133.5);
  assert.equal(ambiente.DB.rows.find(r => r.origem === 'demo').energia_wh, 2474.85);
});

test('energia da ESP32 continua da ultima leitura da mesma origem e tipo', async () => {
  const ambiente = {
    DB: dbFake(), PANEL_1_TOKEN: 'token-modulo-1', PANEL_2_TOKEN: 'token-modulo-2'
  };
  const instante = Date.now();
  ambiente.DB.rows.push(
    { id: 9001, modulo_id: 'modulo-1', origem: 'demo', simulado: 1,
      instante_ms: instante - 5000, potencia: 150, energia_wh: 2474.85 },
    { id: 9002, modulo_id: 'modulo-1', origem: 'esp32', simulado: 1,
      instante_ms: instante - 30000, potencia: 120, energia_wh: 7 },
    { id: 9003, modulo_id: 'modulo-2', origem: 'esp32', simulado: 0,
      instante_ms: instante - 30000, potencia: 80, energia_wh: 42 }
  );
  const r1 = await chamar('/api/leituras', 'POST',
    leitura, ambiente.PANEL_1_TOKEN, ambiente);
  assert.equal(r1.status, 201);
  const salvo1 = await r1.json();
  assert.ok(salvo1.energiaWh > 8 && salvo1.energiaWh < 8.2,
    'a energia deve continuar de 7 Wh, nao de 2474,85 Wh');
  const r2 = await chamar('/api/leituras', 'POST',
    {...leitura, moduloId:'modulo-2'}, ambiente.PANEL_2_TOKEN, ambiente);
  assert.equal(r2.status, 201);
  const salvo2 = await r2.json();
  assert.equal(salvo2.energiaWh, 0,
    'simulado=true nao herda acumulado ESP32 com simulado=false');
});

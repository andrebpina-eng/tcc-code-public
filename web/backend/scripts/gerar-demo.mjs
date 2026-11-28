import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PASTAS = dirname(fileURLToPath(import.meta.url));
const DESLOCAMENTO_MS = 3 * 60 * 60 * 1000; // Horário de Fortaleza: UTC-03
const INTERVALO_MIN = 10;
const arredondar = (x, casas = 2) => Number(x.toFixed(casas));

function valores(minuto, dia, modulo) {
  const progresso = (minuto - 360) / 720; // 06:00 até 18:00
  const sol = progresso > 0 && progresso < 1 ? Math.sin(Math.PI * progresso) ** 1.45 : 0;
  const variacao = 0.97 - 0.07 * Math.sin((minuto + dia * 33) / 37 + modulo) ** 2;
  const nuvem1 = 0.20 * Math.exp(-(((minuto - 615 - dia * 11) / 45) ** 2));
  const nuvem2 = 0.14 * Math.exp(-(((minuto - 840 + modulo * 18) / 50) ** 2));
  const radiacao = Math.max(0, sol * (variacao - nuvem1 - nuvem2));
  const corrente = sol === 0 ? 0 : arredondar(Math.min(8.1, 8.0 * radiacao * (modulo === 1 ? 1 : 0.93)));
  const tensao = sol === 0 ? 0 : arredondar(15.4 + 2.7 * Math.min(1, sol) - (modulo === 2 ? 0.25 : 0));
  const temperatura = arredondar(25 + 1.3 * Math.sin((minuto + dia * 30) / 160) + 25 * sol + (modulo === 2 ? 2 : 0), 1);
  const potencia = arredondar(tensao * corrente);
  return { tensao, corrente, temperatura, potencia };
}

export function gerarLeituras({ agora = new Date(), dias = 3 } = {}) {
  if (!(agora instanceof Date) || !Number.isFinite(agora.getTime())) throw new Error('Data inválida');
  if (!Number.isInteger(dias) || dias < 1 || dias > 7) throw new Error('dias deve ser de 1 a 7');
  const local = new Date(agora.getTime() - DESLOCAMENTO_MS);
  const dataHojeUTC = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const leituras = [];
  for (let modulo = 1; modulo <= 2; modulo++) {
    let anterior = null;
    let energia = 0;
    for (let d = dias - 1; d >= 0; d--) {
      const inicioDia = dataHojeUTC - d * 86400000 + DESLOCAMENTO_MS;
      for (let minuto = 0; minuto < 1440; minuto += INTERVALO_MIN) {
        const instante_ms = inicioDia + minuto * 60000;
        if (instante_ms > agora.getTime()) break;
        const v = valores(minuto, d, modulo);
        if (anterior) {
          const delta = (instante_ms - anterior.instante_ms) / 3600000;
          energia += (anterior.potencia + v.potencia) / 2 * delta;
        }
        const leitura = {
          modulo_id: `modulo-${modulo}`,
          instante_ms,
          timestamp: new Date(instante_ms).toISOString(),
          ...v,
          energia_wh: arredondar(energia, 5),
          simulado: 1
        };
        leituras.push(leitura);
        anterior = leitura;
      }
    }
  }
  return leituras;
}

export function gerarSQL(leituras) {
  const colunas = '(modulo_id, timestamp, instante_ms, tensao, corrente, temperatura, potencia, energia_wh, simulado)';
  const linhas = leituras.map(r => {
    const valoresSQL = `'${r.modulo_id}', '${r.timestamp}', ${r.instante_ms}, ${r.tensao}, ${r.corrente}, ${r.temperatura}, ${r.potencia}, ${r.energia_wh}, 1`;
    return `INSERT INTO leituras ${colunas} SELECT ${valoresSQL} WHERE NOT EXISTS (SELECT 1 FROM leituras WHERE modulo_id = '${r.modulo_id}' AND instante_ms = ${r.instante_ms});`;
  });
  return ['-- DADOS FICTÍCIOS (simulado=1). Não representam medições reais.',
          '-- Idempotente para timestamps iguais: executar novamente não duplica registros.',
          ...linhas, ''].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const dias = process.argv[2] === undefined ? 3 : Number(process.argv[2]);
  const leituras = gerarLeituras({ dias });
  const saida = join(PASTAS, '..', '.seed', 'leituras-demo.sql');
  await mkdir(dirname(saida), { recursive: true });
  await writeFile(saida, gerarSQL(leituras), 'utf8');
  console.log(`Geradas ${leituras.length} leituras fictícias (${dias} dias, 2 módulos, a cada 10 minutos).`);
  console.log(`Arquivo: ${saida}`);
  console.log('Confira o SQL antes de rodar npm run demo:remote.');
}

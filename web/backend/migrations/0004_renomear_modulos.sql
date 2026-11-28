-- Renomeia as identificações dos módulos mantendo as medições históricas.
-- Não altere as migrações 0001-0003: esta migração é aplicada uma única vez pelo Wrangler.
-- D1 executa cada migração em transação implícita (sem BEGIN/COMMIT explícitos).
-- CHECK antigo impede UPDATE direto; portanto, é necessário recriar a tabela.
CREATE TABLE leituras_modulos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  modulo_id TEXT NOT NULL CHECK (modulo_id IN ('modulo-1','modulo-2')),
  timestamp TEXT NOT NULL,
  instante_ms INTEGER NOT NULL,
  tensao REAL NOT NULL,
  corrente REAL NOT NULL,
  temperatura REAL NOT NULL,
  potencia REAL NOT NULL,
  energia_wh REAL NOT NULL DEFAULT 0,
  simulado INTEGER NOT NULL DEFAULT 0 CHECK (simulado IN (0,1)),
  origem TEXT NOT NULL DEFAULT 'demo' CHECK (origem IN ('demo','esp32'))
);
INSERT INTO leituras_modulos
  (id, modulo_id, timestamp, instante_ms, tensao, corrente, temperatura,
   potencia, energia_wh, simulado, origem)
SELECT id,
  CASE painel_id WHEN 'painel-1' THEN 'modulo-1'
                 WHEN 'painel-2' THEN 'modulo-2' END,
  timestamp, instante_ms, tensao, corrente, temperatura,
  potencia, energia_wh, simulado, origem
FROM leituras;
DROP TABLE leituras;
ALTER TABLE leituras_modulos RENAME TO leituras;
CREATE INDEX idx_leituras_modulo_tempo
  ON leituras (modulo_id, instante_ms DESC, id DESC);

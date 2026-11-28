-- Registros antigos/importados ficam marcados como demo.
-- Apenas requisições POST autenticadas receberão origem = 'esp32'.
-- Mantém o índice por painel e horário existente na migração 0002.
ALTER TABLE leituras ADD COLUMN origem TEXT NOT NULL DEFAULT 'demo'
  CHECK (origem IN ('demo', 'esp32'));

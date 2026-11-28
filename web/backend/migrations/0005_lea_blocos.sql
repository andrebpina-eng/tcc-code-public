-- Banco de blocos horarios de medicoes experimentais do LEA.
-- Uma linha contem os dois modulos; a tabela leituras permanece inalterada.
CREATE TABLE IF NOT EXISTS lea_blocos (
  inicio_ms INTEGER PRIMARY KEY,
  fim_ms INTEGER NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade >= 1),
  sha256_dados TEXT NOT NULL,
  dados_json TEXT NOT NULL CHECK (json_valid(dados_json)),
  faixas_json TEXT NOT NULL CHECK (json_valid(faixas_json)),
  CHECK (fim_ms > inicio_ms)
);

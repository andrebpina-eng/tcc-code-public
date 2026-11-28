-- Histórico de medições sem dados fictícios inseridos.
CREATE TABLE IF NOT EXISTS leituras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  painel_id TEXT NOT NULL CHECK (painel_id IN ('painel-1','painel-2')),
  timestamp TEXT NOT NULL,
  instante_ms INTEGER NOT NULL,
  tensao REAL NOT NULL,
  corrente REAL NOT NULL,
  temperatura REAL NOT NULL,
  potencia REAL NOT NULL,
  energia_wh REAL NOT NULL DEFAULT 0,
  simulado INTEGER NOT NULL DEFAULT 0 CHECK (simulado IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_leituras_painel_id ON leituras (painel_id, id DESC);

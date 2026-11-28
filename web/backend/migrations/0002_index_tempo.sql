-- Consultar na ordem real das medições, inclusive após importação retroativa.
-- Usamos apenas um índice para reduzir gravações cobradas no D1 Free.
DROP INDEX IF EXISTS idx_leituras_painel_id;
CREATE INDEX IF NOT EXISTS idx_leituras_painel_tempo ON leituras (painel_id, instante_ms DESC, id DESC);

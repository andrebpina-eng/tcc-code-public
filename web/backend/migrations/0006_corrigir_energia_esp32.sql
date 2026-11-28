-- Recalcula somente energia_wh, uma grandeza derivada, de registros ESP32.
-- Antes, leituras simuladas da ESP32 herdavam energia acumulada da origem 'demo'.
-- Tensao, corrente, temperatura, potencia, timestamp e demais campos nao mudam.
-- Registros 'demo' e a tabela lea_blocos nao sao alterados.
-- A primeira leitura de cada serie (modulo_id, simulado) comeca em 0 Wh.
-- Recalculo idempotente, por integracao trapezoidal ate 60 segundos.
WITH ordenadas AS (
  SELECT id, modulo_id, simulado, instante_ms, potencia,
         LAG(instante_ms) OVER (
           PARTITION BY modulo_id, simulado ORDER BY instante_ms, id
         ) AS anterior_ms,
         LAG(potencia) OVER (
           PARTITION BY modulo_id, simulado ORDER BY instante_ms, id
         ) AS anterior_potencia
  FROM leituras
  WHERE origem = 'esp32'
),
incrementos AS (
  SELECT id, modulo_id, simulado, instante_ms,
         CASE
           WHEN anterior_ms IS NOT NULL
            AND instante_ms > anterior_ms
            AND instante_ms - anterior_ms <= 60000
           THEN (anterior_potencia + potencia) / 2.0
                * (instante_ms - anterior_ms) / 3600000.0
           ELSE 0.0
         END AS incremento_wh
  FROM ordenadas
),
acumuladas AS (
  SELECT id, ROUND(
    SUM(incremento_wh) OVER (
      PARTITION BY modulo_id, simulado
      ORDER BY instante_ms, id
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ), 6
  ) AS energia_corrigida
  FROM incrementos
)
UPDATE leituras
SET energia_wh = acumuladas.energia_corrigida
FROM acumuladas
WHERE leituras.id = acumuladas.id
  AND leituras.origem = 'esp32';

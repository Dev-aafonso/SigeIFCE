\set ON_ERROR_STOP on
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';

SELECT pg_size_pretty(pg_database_size(current_database())) AS tamanho_do_banco;

SELECT relname AS tabela,
       pg_size_pretty(pg_total_relation_size(relid)) AS total,
       pg_size_pretty(pg_table_size(relid)) AS dados_e_toast,
       pg_size_pretty(pg_indexes_size(relid)) AS indices,
       n_live_tup AS linhas_estimadas,
       n_dead_tup AS linhas_mortas_estimadas
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 15;

-- A mesma regra de intervalos semiabertos do fluxo de inscrição por ação.
WITH inscricoes AS (
  SELECT r.id, r."userId", a."startDate", a."endDate"
  FROM "Registration" r
  JOIN "Action" a ON a.id = r."actionId"
  JOIN "Event" e ON e.id = a."eventId"
  WHERE r.status = 'ACTIVE' AND a.status <> 'CANCELADA' AND e.status <> 'CANCELADO'
)
SELECT count(*) AS pares_com_conflito,
       count(DISTINCT primeira."userId") AS participantes_com_conflito
FROM inscricoes primeira
JOIN inscricoes segunda ON primeira."userId" = segunda."userId" AND primeira.id < segunda.id
  AND primeira."startDate" < segunda."endDate" AND primeira."endDate" > segunda."startDate";

ROLLBACK;

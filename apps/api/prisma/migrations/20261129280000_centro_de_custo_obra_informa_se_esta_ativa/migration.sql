-- Centro de custo (PLU-362), 3ª revisão independente (S2 web): a ficha do projeto sabe se ele está ativo.
--
-- Por que: a ficha (modal e página inteira) lê um projeto ativo OU inativo, mas a API recusa criar entrada ou saída em projeto
-- inativo. Sem o dado, a tela mostrava "Nova entrada" e "Nova saída" num projeto que ia recusar. A função agora devolve `ativa`.
-- O retorno muda, então a função é recriada (mesmo nome, argumento, exigência da tela e grants).
BEGIN;
SET LOCAL lock_timeout = '15s';

DROP FUNCTION plugga_security.centro_de_custo_obra(uuid);
CREATE FUNCTION plugga_security.centro_de_custo_obra(p_id uuid)
RETURNS TABLE(id uuid, nome text, empresa text, cliente_id uuid, tipo text, responsavel_id uuid, inicio_em timestamptz, orcamento numeric, marcos_total integer, marcos_feitos integer, ativa boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT o.id, o.nome, o.company_id, o.client_id, o.tipo::text, o.responsavel_id, o.inicio_em, o.orcamento,
         (SELECT count(*)::integer FROM public.marcos_de_obra mo WHERE mo.obra_id = o.id),
         (SELECT count(mo.feito_em)::integer FROM public.marcos_de_obra mo WHERE mo.obra_id = o.id),
         o.ativa
    FROM public.obras o
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND o.id = p_id
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_obra(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_obra(uuid) TO plugga_runtime;

COMMIT;

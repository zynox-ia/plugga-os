-- A checagem diferida ocorre no COMMIT, depois da função SECURITY DEFINER
-- retornar. Ela precisa enxergar a rodada criada para o Comercial sem conceder
-- leitura de atividades comerciais à Engenharia.
ALTER FUNCTION public.check_activity_current_round() SECURITY DEFINER;
ALTER FUNCTION public.check_activity_current_round() SET search_path = pg_catalog, pg_temp;

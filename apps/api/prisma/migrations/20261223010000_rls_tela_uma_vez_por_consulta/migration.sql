-- Desempenho, sem mudar quem enxerga ou altera o quê: a permissão passa a ser avaliada uma vez por consulta, não por linha.
-- Com 1.343 clientes e 1.538 negócios, /clientes e /leads/duplicidade estouravam os 5 s da transação (500).
-- ALTER POLICY preserva nome, comando, papéis e permissive/restrictive; só muda a expressão indicada.
--
-- Três substituições, cada uma equivalente à anterior:
-- 1. tem_tela(constantes): não depende da linha; vira (SELECT tem_tela(...)).
-- 2. negocio(deal_id) e cliente(client_id), só em USING (linhas existentes): valem "tem a tela E o pai existe".
--    A coluna é NOT NULL com chave estrangeira validada e não adiável, então o pai sempre existe e sobra a tela.
--    Em WITH CHECK as funções continuam: ali a linha é nova e o pai ainda não foi conferido.
-- 3. registro(owner_id, telas): a função ignora o dono; recebe NULL para ser avaliada uma vez. Se um dia passar
--    a considerar o dono, estas políticas negam (falham fechadas) e precisam ser revistas.
BEGIN;
SET LOCAL lock_timeout = '15s';
SET LOCAL search_path = public;

ALTER POLICY rls_atualizar ON public.arquivos_de_ordens_de_servico
  USING ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));
ALTER POLICY rls_inserir ON public.arquivos_de_ordens_de_servico
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));
ALTER POLICY rls_ler ON public.arquivos_de_ordens_de_servico
  USING ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));
ALTER POLICY rls_apagar ON public.client_contacts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])));
ALTER POLICY rls_atualizar ON public.client_contacts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])));
ALTER POLICY rls_ler ON public.client_contacts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])));
ALTER POLICY rls_ler ON public.client_notes
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])));
ALTER POLICY rls_delete ON public.clients
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])));
ALTER POLICY rls_insert ON public.clients
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])));
ALTER POLICY rls_ler ON public.clients
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])));
ALTER POLICY rls_update ON public.clients
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])));
ALTER POLICY rls_atualizar ON public.comprovantes_de_pagamento
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_inserir ON public.comprovantes_de_pagamento
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_ler ON public.comprovantes_de_pagamento
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_inserir ON public.conferencias_de_plataforma
  WITH CHECK (((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.usinas'::text])) AND (conferida_por_id = plugga_security.usuario_id())));
ALTER POLICY rls_atualizar ON public.configuracoes_de_tipo_de_ordem
  USING ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text], true)))
  WITH CHECK (((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text], true)) AND (atualizado_por_id = plugga_security.usuario_id())));
ALTER POLICY rls_inserir ON public.configuracoes_de_tipo_de_ordem
  WITH CHECK (((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text], true)) AND (atualizado_por_id = plugga_security.usuario_id())));
ALTER POLICY rls_uc_pipeline ON public.consumer_units
  USING (((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])) AND (SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text]))));
ALTER POLICY rls_delete ON public.contracts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.contratos'::text])));
ALTER POLICY rls_insert ON public.contracts
  WITH CHECK (((SELECT plugga_security.tem_tela(ARRAY['crm.contratos'::text])) AND plugga_security.cliente_para_contrato(client_id, true) AND ((opportunity_id IS NULL) OR plugga_security.oportunidade_para_contrato(opportunity_id, client_id))));
ALTER POLICY rls_ler ON public.contracts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.contratos'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_update ON public.contracts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.contratos'::text])))
  WITH CHECK (((SELECT plugga_security.tem_tela(ARRAY['crm.contratos'::text])) AND plugga_security.cliente_para_contrato(client_id, true) AND ((opportunity_id IS NULL) OR plugga_security.oportunidade_para_contrato(opportunity_id, client_id))));
ALTER POLICY rls_inserir ON public.cotacoes_de_compra
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text])));
ALTER POLICY rls_ler ON public.cotacoes_de_compra
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.fornecedores'::text, 'suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_ler ON public.deal_consumer_units
  USING (((SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text])) AND (SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text]))));
ALTER POLICY rls_apagar ON public.deal_history
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_atualizar ON public.deal_history
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_ler ON public.deal_history
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_ler ON public.deal_tags
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_delete ON public.deals
  USING ((SELECT plugga_security.registro(NULL::uuid, '{crm.pipelines}'::text[])));
ALTER POLICY rls_insert ON public.deals
  WITH CHECK (((SELECT plugga_security.registro(NULL::uuid, '{crm.pipelines}'::text[])) AND plugga_security.vinculos_negocio(pipeline_id, stage_id, client_id, contact_id, loss_reason_id)));
ALTER POLICY rls_configurar ON public.forecast_goals
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)));
ALTER POLICY rls_ler ON public.forecast_goals
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_atualizar ON public.fornecedores
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.fornecedores'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.fornecedores'::text])));
ALTER POLICY rls_inserir ON public.fornecedores
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.fornecedores'::text])));
ALTER POLICY rls_ler ON public.fornecedores
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.fornecedores'::text, 'suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_inserir ON public.historico_de_ordens_de_servico
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));
ALTER POLICY rls_ler ON public.historico_de_ordens_de_servico
  USING ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));
ALTER POLICY rls_atualizar ON public.itens_de_estoque
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.estoque'::text, 'suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.estoque'::text, 'suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_inserir ON public.itens_de_estoque
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.estoque'::text])));
ALTER POLICY rls_ler ON public.itens_de_estoque
  USING ((SELECT plugga_security.tem_tela('{suprimentos.estoque,suprimentos.compras,financeiro.pagar,financeiro.receber,financeiro.conciliacao,financeiro.fiscal}'::text[])));
ALTER POLICY rls_apagar ON public.itens_de_pedido
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text])));
ALTER POLICY rls_inserir ON public.itens_de_pedido
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text])));
ALTER POLICY rls_inserir_da_engenharia ON public.itens_de_pedido
  WITH CHECK (((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])) AND (EXISTS ( SELECT 1
   FROM pedidos_de_compra p
  WHERE ((p.id = itens_de_pedido.pedido_id) AND (p.ordem_de_servico_id IS NOT NULL) AND (p.criado_por_id = plugga_security.usuario_id()) AND (p.etapa = 'pedido_gerado'::compras_etapa) AND (p.cancelado_em IS NULL))))));
ALTER POLICY rls_ler ON public.itens_de_pedido
  USING ((SELECT plugga_security.tem_tela('{suprimentos.compras,financeiro.pagar,financeiro.receber,financeiro.conciliacao,financeiro.fiscal}'::text[])));
ALTER POLICY rls_ler_da_engenharia ON public.itens_de_pedido
  USING (((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])) AND (EXISTS ( SELECT 1
   FROM pedidos_de_compra p
  WHERE ((p.id = itens_de_pedido.pedido_id) AND (p.ordem_de_servico_id IS NOT NULL))))));
ALTER POLICY rls_apagar ON public.lead_contacts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_atualizar ON public.lead_contacts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_ler ON public.lead_contacts
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_apagar ON public.lead_documents
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_atualizar ON public.lead_documents
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_ler ON public.lead_documents
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_apagar ON public.lead_profiles
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_atualizar ON public.lead_profiles
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_ler ON public.lead_profiles
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_apagar ON public.lead_proposals
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_atualizar ON public.lead_proposals
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_ler ON public.lead_proposals
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_inserir ON public.lead_segments
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)));
ALTER POLICY rls_ler ON public.lead_segments
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_llm_inserir ON public.llm_chamadas
  WITH CHECK (((processo = 'fatura.visao'::text) AND (SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text, 'energia-opm.ciclos'::text, 'energia-opm.auditoria'::text, 'energia-opm.migracao'::text, 'energia-opm.demanda'::text]))));
ALTER POLICY rls_llm_ler ON public.llm_chamadas
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text], true)));
ALTER POLICY rls_inserir ON public.movimentacoes_de_estoque
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.estoque'::text, 'suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_ler ON public.movimentacoes_de_estoque
  USING ((SELECT plugga_security.tem_tela('{suprimentos.estoque,suprimentos.compras,financeiro.pagar,financeiro.receber,financeiro.conciliacao,financeiro.fiscal}'::text[])));
ALTER POLICY rls_ler ON public.obras
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.estoque'::text, 'suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text, 'engenharia-obras.obras'::text])));
ALTER POLICY rls_gerir ON public.omie_conexoes
  USING (( SELECT (plugga_security.plataforma() OR (SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text], true)))))
  WITH CHECK (( SELECT (plugga_security.plataforma() OR (SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text], true)))));
ALTER POLICY rls_delete ON public.opportunities
  USING ((SELECT plugga_security.registro(NULL::uuid, '{crm.pipelines}'::text[])));
ALTER POLICY rls_insert ON public.opportunities
  WITH CHECK (((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])) AND ((NOT (SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text]))) OR (client_id IS NULL) OR plugga_security.cliente(client_id))));
ALTER POLICY rls_ler ON public.opportunities
  USING ((SELECT plugga_security.registro(NULL::uuid, '{crm.pipelines,financeiro.pagar,financeiro.receber,financeiro.conciliacao,financeiro.fiscal}'::text[])));
ALTER POLICY rls_update ON public.opportunities
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])))
  WITH CHECK (((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])) AND ((NOT (SELECT plugga_security.tem_tela(ARRAY['crm.clientes'::text]))) OR (client_id IS NULL) OR plugga_security.cliente(client_id))));
ALTER POLICY rls_apagar ON public.opportunity_contacts
  USING ((EXISTS ( SELECT 1
   FROM opportunities o
  WHERE ((o.id = opportunity_contacts.opportunity_id) AND (SELECT plugga_security.registro(NULL::uuid, ARRAY['crm.pipelines'::text]))))));
ALTER POLICY rls_atualizar ON public.opportunity_contacts
  USING ((EXISTS ( SELECT 1
   FROM opportunities o
  WHERE ((o.id = opportunity_contacts.opportunity_id) AND (SELECT plugga_security.registro(NULL::uuid, ARRAY['crm.pipelines'::text]))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM opportunities o
  WHERE ((o.id = opportunity_contacts.opportunity_id) AND (SELECT plugga_security.registro(NULL::uuid, ARRAY['crm.pipelines'::text]))))));
ALTER POLICY rls_inserir ON public.opportunity_contacts
  WITH CHECK ((EXISTS ( SELECT 1
   FROM opportunities o
  WHERE ((o.id = opportunity_contacts.opportunity_id) AND (SELECT plugga_security.registro(NULL::uuid, ARRAY['crm.pipelines'::text]))))));
ALTER POLICY rls_atualizar ON public.ordens_de_servico
  USING ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));
ALTER POLICY rls_ler ON public.ordens_de_servico
  USING ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));
ALTER POLICY rls_atualizar ON public.pedidos_de_compra
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_inserir ON public.pedidos_de_compra
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text])));
ALTER POLICY rls_inserir_da_engenharia ON public.pedidos_de_compra
  WITH CHECK (((ordem_de_servico_id IS NOT NULL) AND (solicitante_id = plugga_security.usuario_id()) AND (criado_por_id = plugga_security.usuario_id()) AND (etapa = 'pedido_gerado'::compras_etapa) AND (origem_atendimento IS NULL) AND (cotacao_selecionada_id IS NULL) AND (necessidade_validada_em IS NULL) AND (estoque_decidido_em IS NULL) AND (cotacao_selecionada_em IS NULL) AND (aprovado_em IS NULL) AND (pagamento_registrado_em IS NULL) AND (recebido_em IS NULL) AND (concluido_em IS NULL) AND (cancelado_em IS NULL) AND (valor_cotado IS NULL) AND (valor_faturado IS NULL) AND (SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])) AND (EXISTS ( SELECT 1
   FROM ordens_de_servico o
  WHERE ((o.id = pedidos_de_compra.ordem_de_servico_id) AND (o.situacao <> ALL (ARRAY['concluida'::situacao_da_ordem_de_servico, 'cancelada'::situacao_da_ordem_de_servico])))))));
ALTER POLICY rls_ler ON public.pedidos_de_compra
  USING (((SELECT plugga_security.tem_tela(ARRAY['suprimentos.estoque'::text, 'suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])) OR ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.fornecedores'::text])) AND (EXISTS ( SELECT 1
   FROM cotacoes_de_compra c
  WHERE (c.pedido_id = pedidos_de_compra.id))))));
ALTER POLICY rls_ler_da_engenharia ON public.pedidos_de_compra
  USING (((ordem_de_servico_id IS NOT NULL) AND (SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])) AND (EXISTS ( SELECT 1
   FROM ordens_de_servico o
  WHERE (o.id = pedidos_de_compra.ordem_de_servico_id)))));
ALTER POLICY rls_atualizar ON public.pedidos_de_compra_etapas
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_inserir ON public.pedidos_de_compra_etapas
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_inserir_da_engenharia ON public.pedidos_de_compra_etapas
  WITH CHECK (((etapa = 'pedido_gerado'::compras_etapa) AND (saiu_em IS NULL) AND (SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])) AND (EXISTS ( SELECT 1
   FROM pedidos_de_compra p
  WHERE ((p.id = pedidos_de_compra_etapas.pedido_id) AND (p.ordem_de_servico_id IS NOT NULL) AND (p.criado_por_id = plugga_security.usuario_id()) AND (p.etapa = 'pedido_gerado'::compras_etapa) AND (p.cancelado_em IS NULL))))));
ALTER POLICY rls_ler ON public.pedidos_de_compra_etapas
  USING ((SELECT plugga_security.tem_tela('{suprimentos.compras,financeiro.pagar,financeiro.receber,financeiro.conciliacao,financeiro.fiscal}'::text[])));
ALTER POLICY rls_ler_da_engenharia ON public.pedidos_de_compra_etapas
  USING (((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])) AND (EXISTS ( SELECT 1
   FROM pedidos_de_compra p
  WHERE ((p.id = pedidos_de_compra_etapas.pedido_id) AND (p.ordem_de_servico_id IS NOT NULL))))));
ALTER POLICY rls_configurar ON public.pipeline_loss_reasons
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)));
ALTER POLICY rls_ler ON public.pipeline_loss_reasons
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_membro_configurar ON public.pipeline_members
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)));
ALTER POLICY rls_membro_ler ON public.pipeline_members
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_configurar ON public.pipeline_stages
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)));
ALTER POLICY rls_configurar ON public.pipeline_tags
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)));
ALTER POLICY rls_ler ON public.pipeline_tags
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text])));
ALTER POLICY rls_configurar ON public.pipelines
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'::text], true)));
ALTER POLICY rls_atualizar ON public.plataformas_de_inversor
  USING ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.usinas'::text], true)))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.usinas'::text], true)));
ALTER POLICY rls_inserir ON public.plataformas_de_inversor
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.usinas'::text], true)));
ALTER POLICY rls_atualizar ON public.reservas_de_estoque
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_inserir ON public.reservas_de_estoque
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'::text, 'financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text])));
ALTER POLICY rls_ler ON public.reservas_de_estoque
  USING ((SELECT plugga_security.tem_tela('{suprimentos.estoque,suprimentos.compras,financeiro.pagar,financeiro.receber,financeiro.conciliacao,financeiro.fiscal}'::text[])));
ALTER POLICY rls_segredos ON public.segredos_do_sistema
  USING ((plugga_security.plataforma((chave ~ '^(email|google|integracao|openrouter)\.'::text)) OR ((chave ~ '^integracao\.omie(\.(plugga|waze))?$'::text) AND (plugga_security.plataforma() OR (SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text], true))))))
  WITH CHECK ((plugga_security.plataforma((chave ~ '^(email|google|integracao|openrouter)\.'::text)) OR ((chave ~ '^integracao\.omie(\.(plugga|waze))?$'::text) AND (plugga_security.plataforma() OR (SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'::text, 'financeiro.receber'::text, 'financeiro.conciliacao'::text, 'financeiro.fiscal'::text], true))))));
ALTER POLICY rls_inserir ON public.termos_de_ordens_de_servico
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));
ALTER POLICY rls_ler ON public.termos_de_ordens_de_servico
  USING ((SELECT plugga_security.tem_tela(ARRAY['engenharia-obras.os'::text, 'engenharia-obras.instalacoes'::text, 'engenharia-obras.manutencao'::text, 'engenharia-obras.visitas'::text])));

COMMIT;

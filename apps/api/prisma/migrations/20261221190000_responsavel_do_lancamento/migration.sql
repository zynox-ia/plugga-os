-- Quem responde pelo lançamento (campo "Responsável" do Novo lançamento da Visão geral).
-- Opcional: os lançamentos que já existem ficam sem responsável, sem preenchimento retroativo.
ALTER TABLE public.lancamentos ADD COLUMN responsavel_id uuid;
ALTER TABLE public.lancamentos
  ADD CONSTRAINT lancamentos_responsavel_id_fkey FOREIGN KEY (responsavel_id) REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX lancamentos_responsavel_id_idx ON public.lancamentos (responsavel_id);

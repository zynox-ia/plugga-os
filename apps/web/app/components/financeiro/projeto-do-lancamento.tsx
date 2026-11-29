"use client";

import type { Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";
import { FolderKanban, Save } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { enviar, type ErroDoFormulario } from "../../lib/clientes";
import { projetosDaEmpresa } from "../../lib/ficha-do-lancamento";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import { Alert, Button, Dialog } from "../ui";

/** O valor da opção "Sem projeto": o menu não aceita valor vazio, e a API tira o vínculo com `null`. */
export const SEM_PROJETO = "sem-projeto";

/** As opções do campo Projeto: "Sem projeto" primeiro e os projetos ativos da empresa por nome. */
export function opcoesDeProjeto(projetos: readonly { id: string; nome: string }[]) {
  return [
    { value: SEM_PROJETO, label: "Sem projeto", icon: <FolderKanban /> },
    ...projetos.map((p) => ({ value: p.id, label: p.nome, icon: <FolderKanban /> })),
  ];
}

/**
 * Só o projeto do lançamento (B3, PLU-362): vale em qualquer etapa menos cancelado, inclusive depois de
 * pago ou recebido, e fica na linha do tempo. É o que a ficha oferece quando o "Editar" não se aplica.
 */
export function ProjetoDoLancamento({ opcoes, lancamento, aoCancelar, aoSalvar }: {
  opcoes: OpcoesDoFinanceiro;
  lancamento: Lancamento;
  aoCancelar: () => void;
  aoSalvar: (lancamento: Lancamento) => void;
}) {
  const [projetoId, setProjetoId] = useState(lancamento.projeto?.id ?? "");
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const projetos = useMemo(() => opcoesDeProjeto(projetosDaEmpresa(opcoes, lancamento.empresa, lancamento.projeto)), [opcoes, lancamento.empresa, lancamento.projeto]);

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (projetoId === (lancamento.projeto?.id ?? "")) { aoCancelar(); return; }
    setEnviando(true); setErro(null);
    const r = await enviar<Lancamento>(`/api/financeiro/lancamentos/${lancamento.id}`, "PATCH", { projetoId: projetoId || null });
    setEnviando(false);
    if (r.ok) { aoSalvar(r.dados); return; }
    setErro(r.erro);
  }

  return <Dialog title={`Projeto de ${lancamento.codigo}`} size="estreita" icon={<FolderKanban size={20} />} onClose={aoCancelar}
    description="Vincule, troque ou retire o projeto. Só o projeto muda; a troca fica na linha do tempo."
    footer={<Button type="submit" form="form-projeto-do-lancamento" icon={<Save size={16} />} disabled={enviando}>{enviando ? "Salvando…" : "Salvar projeto"}</Button>}>
    <form id="form-projeto-do-lancamento" className="ui-dialog-form" onSubmit={(e) => void salvar(e)} noValidate>
      {erro?.mensagem ? <Alert tone="danger" title={erro.mensagem} /> : null}
      <CampoDeMenu label="Projeto" options={projetos} value={projetoId || SEM_PROJETO} icon={<FolderKanban />} placeholder="Sem projeto"
        error={erro?.porCampo.projetoId} onChange={(v) => setProjetoId(v === SEM_PROJETO ? "" : v)} />
    </form>
  </Dialog>;
}

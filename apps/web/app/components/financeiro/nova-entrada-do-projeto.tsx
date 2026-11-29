"use client";

import type { Lancamento } from "@plugga/shared";
import { Building2, CalendarDays, FolderKanban, Lock, Plus, Receipt, Tag, UserRound } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { lerErro } from "../../lib/clientes";
import { categoriasDaEntrada, competenciasParaEscolher } from "../../lib/cobranca-manual";
import { hojeEmManaus, ROTULO_DA_EMPRESA } from "../../lib/compras";
import { nomeDoCliente, type Projeto } from "../../lib/centro-de-custo";
import { valorEmDigitacao } from "../../lib/ficha-do-lancamento";
import { corpoDaNovaEntrada, mensagemDaCobrancaRepetida, mensagemDoFormulario, novaEntradaVazia, type CamposDaNovaEntrada } from "../../lib/novo-lancamento-do-projeto";
import estilosCompras from "../compras/compras.module.css";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import { Alert, Button, DatePicker, Dialog, Skeleton, TextField, TextareaField } from "../ui";
import styles from "./centro-de-custo.module.css";
import { useOpcoesDoFinanceiro } from "./use-opcoes-do-financeiro";

export function CampoTravado({ rotulo, icone, children }: { rotulo: string; icone: ReactNode; children: ReactNode }) {
  return <div className="ui-field">
    <span className="ui-field-label">{rotulo}</span>
    <div className={`${estilosCompras.escolhido} ${styles.travado}`}>
      <span className={styles.valorTravado}>{icone}{children}</span>
      <Lock size={14} aria-hidden="true" />
    </div>
  </div>;
}

type ErroDoFormulario = { mensagem: string; porCampo: Record<string, string> };

/** O projeto, o cliente e a empresa vêm travados da ficha: um erro deles só pode aparecer no alerta. */
const CAMPOS_TRAVADOS = ["projetoId", "empresa", "clientId"] as const;

/**
 * Nova entrada a partir do centro de custo (pedido do André em 27/11/2026): o formulário de cobrança do Financeiro
 * com o cliente, o projeto e a empresa já preenchidos e travados, mais a categoria de receita que o Financeiro
 * exige (B4). Cria a cobrança de verdade (`POST /api/financeiro/cobrancas`, com o `projetoId`); depois de criada,
 * `aoCriar` recebe o lançamento e quem abriu o formulário recarrega o projeto do servidor.
 */
export function NovaEntradaDoProjeto({ projeto, aoFechar, aoCriar }: { projeto: Projeto; aoFechar: () => void; aoCriar: (lancamento: Lancamento) => void }) {
  const hoje = hojeEmManaus();
  const competencias = competenciasParaEscolher(hoje);
  const { leitura, tentarDeNovo } = useOpcoesDoFinanceiro();
  const [campos, setCampos] = useState<CamposDaNovaEntrada>(() => novaEntradaVazia(competencias[1]?.value ?? competencias[0]!.value));
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const mudar = (parcial: Partial<CamposDaNovaEntrada>) => setCampos((c) => ({ ...c, ...parcial }));
  const e = (campo: string) => erro?.porCampo[campo];
  const semCliente = projeto.cliente === null;
  const alvo = { id: projeto.id, empresa: projeto.empresa, cliente: projeto.cliente };
  const focarErro = () => requestAnimationFrame(() => (formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>('[role="alert"]'))?.focus());

  const categorias = leitura.tipo === "pronto" ? categoriasDaEntrada(leitura.opcoes, projeto.empresa).map((c) => ({ value: c.id, label: c.nome, description: c.codigo, icon: <span className={styles.icone18}><Tag /></span>, grupo: `${c.grupo.codigo} · ${c.grupo.nome}` })) : [];

  async function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const { corpo, porCampo } = corpoDaNovaEntrada(campos, alvo, hoje);
    if (!corpo) { setErro({ mensagem: mensagemDoFormulario({ mensagem: "Confira os campos destacados.", porCampo }, CAMPOS_TRAVADOS), porCampo }); focarErro(); return; }
    setEnviando(true); setErro(null);
    try {
      const resposta = await fetch("/api/financeiro/cobrancas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
      const dados: unknown = await resposta.json().catch(() => null);
      if (resposta.ok) { aoCriar(dados as Lancamento); return; }
      const repetida = resposta.status === 409 ? mensagemDaCobrancaRepetida(dados, alvo, campos.competencia) : null;
      const lido = lerErro(dados, "Não foi possível criar a entrada. Tente de novo.");
      setErro(repetida ? { mensagem: repetida, porCampo: {} } : { mensagem: mensagemDoFormulario(lido, CAMPOS_TRAVADOS), porCampo: lido.porCampo });
      focarErro();
    } catch {
      setErro({ mensagem: "Sem conexão com o servidor. Tente de novo.", porCampo: {} });
    } finally {
      setEnviando(false);
    }
  }

  return <Dialog title="Nova entrada" icon={<Receipt size={20} />} onClose={aoFechar}
    description="Uma cobrança em Lançamentos, já vinculada a este projeto."
    footer={<Button type="submit" form="form-nova-entrada-do-projeto" icon={<Plus size={16} />} disabled={enviando || leitura.tipo !== "pronto" || semCliente}>{enviando ? "Criando…" : "Criar entrada"}</Button>}>
    {leitura.tipo === "lendo" ? <Skeleton label="Carregando as categorias do Financeiro" /> : leitura.tipo === "erro"
      ? <Alert tone="danger" title="Erro: não deu para carregar as categorias do Financeiro."><Button variant="secondary" size="sm" onClick={tentarDeNovo}>Tentar de novo</Button></Alert>
      : <form ref={formRef} id="form-nova-entrada-do-projeto" className="ui-dialog-form" onSubmit={(ev) => void criar(ev)} noValidate>
        {erro ? <Alert tone="danger" title={`Erro: ${erro.mensagem}`} /> : null}
        {semCliente ? <Alert tone="info" title="Este projeto é interno e não tem cliente: a cobrança precisa de um cliente." /> : null}
        <div className="ui-dialog-grid">
          <CampoTravado rotulo="Cliente" icone={<UserRound size={15} aria-hidden="true" />}>{nomeDoCliente(projeto)}</CampoTravado>
          <CampoTravado rotulo="Empresa" icone={<Building2 size={15} aria-hidden="true" />}>{ROTULO_DA_EMPRESA[projeto.empresa]}</CampoTravado>
        </div>
        <CampoTravado rotulo="Projeto" icone={<FolderKanban size={15} aria-hidden="true" />}>{projeto.nome}</CampoTravado>
        <div className="ui-dialog-grid">
          <CampoDeMenu label="Categoria" required options={categorias} value={campos.categoriaId || undefined} icon={<span className={styles.icone18}><Tag /></span>} placeholder="Selecione a categoria"
            sempreComBusca dicaDaBusca="Buscar categoria…" error={e("categoriaId")} onChange={(v) => mudar({ categoriaId: v })} />
          <CampoDeMenu label="Competência" required options={competencias} value={campos.competencia} icon={<span className={styles.icone18}><CalendarDays /></span>} error={e("competencia")}
            onChange={(v) => mudar({ competencia: v })} />
        </div>
        <TextField label="Descrição" required maxLength={200} value={campos.descricao} onChange={(ev) => mudar({ descricao: ev.target.value })} placeholder="Ex.: 4ª parcela · comissionamento" error={e("descricao")} />
        <div className="ui-dialog-grid">
          <TextField label="Valor" required inputMode="decimal" prefix="R$" placeholder="0,00" value={campos.valor} onChange={(ev) => mudar({ valor: valorEmDigitacao(ev.target.value) })} error={e("valor")} />
          <div className={styles.semAjuda}><DatePicker label="Vencimento" required min={hoje} value={campos.vencimento} onChange={(v) => mudar({ vencimento: v })} error={e("vencimento")} hint="" /></div>
        </div>
        <TextareaField label="Observação" maxLength={2000} value={campos.observacao} onChange={(ev) => mudar({ observacao: ev.target.value })} error={e("observacao")} />
      </form>}
  </Dialog>;
}

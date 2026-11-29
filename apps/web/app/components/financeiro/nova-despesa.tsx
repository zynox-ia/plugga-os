"use client";

import { Building2, CalendarDays, FileText, FolderKanban, Plus, Receipt, Tag, UserRound } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";

import { competenciasParaEscolher } from "../../lib/cobranca-manual";
import { hojeEmManaus, ROTULO_DA_EMPRESA } from "../../lib/compras";
import { GRUPOS_PARA_ESCOLHER, nomeDoCliente, problemasDaNovaDespesa, saidaNova, type CamposDaNovaDespesa, type Projeto, type Saida } from "../../lib/centro-de-custo";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import styles from "./centro-de-custo.module.css";
import { CampoTravado } from "./nova-entrada-do-projeto";
import { Alert, Button, CurrencyField, DatePicker, Dialog, Heading, TextField, TextareaField } from "../ui";

/**
 * Despesas criadas no Centro de custo (PLU-362), por enquanto só em memória,
 * nesta aba do navegador, como as entradas novas: a gravação em Lançamentos é a
 * fatia seguinte (F7). Valem para a lista, a ficha em modal e a página do
 * projeto enquanto a pessoa navega; recarregar a página apaga tudo.
 */
type Estado = Readonly<Record<string, readonly Saida[]>>;
let estado: Estado = {};
let sequencia = 0;
const ouvintes = new Set<() => void>();
const NENHUMA: readonly Saida[] = [];
const VAZIO: Estado = {};

function assinar(ouvinte: () => void) {
  ouvintes.add(ouvinte);
  return () => { ouvintes.delete(ouvinte); };
}

function guardar(projetoId: string, saida: Saida) {
  estado = { ...estado, [projetoId]: [saida, ...(estado[projetoId] ?? NENHUMA)] };
  for (const ouvinte of ouvintes) ouvinte();
}

/** As despesas criadas nesta sessão, por projeto. */
export function useSaidasNovas(): Estado {
  return useSyncExternalStore(assinar, () => estado, () => VAZIO);
}

export const saidasNovasDe = (novas: Estado, projetoId: string): readonly Saida[] => novas[projetoId] ?? NENHUMA;

const VAZIA: CamposDaNovaDespesa = { projetoId: "", categoria: "", favorecido: "", competencia: "", vencimento: "", descricao: "", valor: "", observacao: "" };

/**
 * Nova despesa a partir do centro de custo (pedido do André em 27/11/2026): o
 * formulário de conta a pagar do Financeiro com o campo Projeto, obrigatório. A
 * despesa continua sendo um lançamento do Financeiro; o centro de custo só
 * oferece o atalho. Por enquanto, criar a guarda em memória no projeto escolhido.
 * Com `projeto` (a ficha do projeto), ele já vem escolhido e travado, com o cliente e a
 * empresa, e o formulário se chama "Nova saída", como o lado onde a conta aparece.
 */
export function NovaDespesa({ projetos, projeto, aoFechar, aoCriar }: { projetos: readonly Projeto[]; projeto?: Projeto; aoFechar: () => void; aoCriar: (projeto: Projeto, saida: Saida) => void }) {
  const hoje = hojeEmManaus();
  const competencias = competenciasParaEscolher(hoje);
  const [campos, setCampos] = useState<CamposDaNovaDespesa>({ ...VAZIA, projetoId: projeto?.id ?? "", competencia: competencias[1]?.value ?? competencias[0]!.value });
  const [erros, setErros] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const mudar = (parcial: Partial<CamposDaNovaDespesa>) => { setCampos((c) => ({ ...c, ...parcial })); if (Object.keys(erros).length) setErros({}); };
  const escolhido = projeto ?? projetos.find((p) => p.id === campos.projetoId) ?? null;

  const opcoesDeProjeto = projetos.map((p) => ({ value: p.id, label: p.nome, description: `${nomeDoCliente(p)} · ${ROTULO_DA_EMPRESA[p.empresa]}`, icon: <FolderKanban /> }));
  const opcoesDeCategoria = GRUPOS_PARA_ESCOLHER.map((c) => ({ value: c.id, label: c.rotulo, description: c.nota, icon: <span className={styles.icone18}><Tag /></span> }));

  function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const problemas = problemasDaNovaDespesa(campos, projetos.map((p) => p.id));
    setErros(problemas);
    if (Object.keys(problemas).length || !escolhido) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    sequencia += 1;
    const saida = saidaNova(campos, sequencia);
    guardar(escolhido.id, saida);
    aoCriar(escolhido, saida);
  }

  return <Dialog title={projeto ? "Nova saída" : "Nova despesa"} icon={<Receipt size={20} />} onClose={aoFechar}
    description={projeto ? "Uma conta a pagar em Lançamentos, já vinculada a este projeto." : "Uma conta a pagar em Lançamentos, já vinculada ao projeto escolhido."}
    footer={<Button type="submit" form="form-nova-despesa" icon={<Plus size={16} />}>{projeto ? "Criar saída" : "Criar despesa"}</Button>}>
    <form ref={formRef} id="form-nova-despesa" className="ui-dialog-form" onSubmit={criar} noValidate>
      {Object.keys(erros).length ? <Alert tone="danger" title="Erro: confira os campos destacados." /> : null}
      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<FolderKanban />}>De qual projeto</Heading></div>
        {projeto ? <>
          <div className="ui-dialog-grid">
            <CampoTravado rotulo="Cliente" icone={<UserRound size={15} aria-hidden="true" />}>{nomeDoCliente(projeto)}</CampoTravado>
            <CampoTravado rotulo="Empresa" icone={<Building2 size={15} aria-hidden="true" />}>{ROTULO_DA_EMPRESA[projeto.empresa]}</CampoTravado>
          </div>
          <CampoTravado rotulo="Projeto" icone={<FolderKanban size={15} aria-hidden="true" />}>{projeto.nome}</CampoTravado>
        </> : <CampoDeMenu label="Projeto" required sempreComBusca dicaDaBusca="Buscar projeto ou cliente…" options={opcoesDeProjeto} value={campos.projetoId || undefined} icon={<FolderKanban />}
          placeholder="Escolha o projeto" error={erros.projetoId} onChange={(v) => mudar({ projetoId: v })} />}
      </section>
      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<FileText />}>O que pagar</Heading></div>
        <div className="ui-dialog-grid">
          <CampoDeMenu label="Categoria" required options={opcoesDeCategoria} value={campos.categoria || undefined} icon={<span className={styles.icone18}><Tag /></span>} placeholder="Selecione a categoria" error={erros.categoria}
            onChange={(v) => mudar({ categoria: v as CamposDaNovaDespesa["categoria"] })} />
          <TextField label="Fornecedor ou favorecido" required maxLength={120} value={campos.favorecido} onChange={(e) => mudar({ favorecido: e.target.value })}
            placeholder="Ex.: Paulo Nascimento (técnico)" error={erros.favorecido} />
        </div>
        <TextField label="Descrição" required maxLength={200} value={campos.descricao} onChange={(e) => mudar({ descricao: e.target.value })} placeholder="Ex.: Ajudante na instalação dos módulos" error={erros.descricao} />
        <div className="ui-dialog-grid">
          <CampoDeMenu label="Competência" required options={competencias} value={campos.competencia} icon={<span className={styles.icone18}><CalendarDays /></span>} error={erros.competencia}
            onChange={(v) => mudar({ competencia: v })} />
          {/* Só o aviso do vencimento passado aparece; a dica fixa do campo, não (padrão das Notas). */}
          <div className={styles.semAjuda}><DatePicker label="Vencimento" required value={campos.vencimento} onChange={(v) => mudar({ vencimento: v })} error={erros.vencimento}
            hint={campos.vencimento && campos.vencimento < hoje ? "Esta data já passou: a conta nasce vencida." : ""} /></div>
        </div>
        <CurrencyField label="Valor" required mascaraDeCentavos value={campos.valor} onValueChange={(v) => mudar({ valor: v })} error={erros.valor} />
        <TextareaField label="Observação" maxLength={2000} value={campos.observacao} onChange={(e) => mudar({ observacao: e.target.value })} placeholder="Ex.: pagar até o meio-dia; comprovante no grupo da equipe" />
      </section>
    </form>
  </Dialog>;
}

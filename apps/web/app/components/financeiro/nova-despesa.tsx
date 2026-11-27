"use client";

import { Building2, CalendarDays, FileText, FolderKanban, Plus, Receipt, Tag } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";

import { competenciasParaEscolher } from "../../lib/cobranca-manual";
import { hojeEmManaus, ROTULO_DA_EMPRESA } from "../../lib/compras";
import { CATEGORIAS_DA_SAIDA, problemasDaNovaDespesa, saidaNova, type CamposDaNovaDespesa, type Projeto, type Saida } from "../../lib/prototipo-centro-de-custo";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import { Alert, Button, CurrencyField, DatePicker, Dialog, Heading, TextField, TextareaField } from "../ui";

/**
 * Despesas criadas no protótipo do Centro de custo (PLU-362): só em memória,
 * nesta aba do navegador, como as entradas novas. Valem para a lista, a ficha em
 * modal e a página do projeto enquanto a pessoa navega; recarregar a página
 * apaga tudo. Nascem aqui, no cliente; não vêm do módulo de exemplos.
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
 * oferece o atalho. No protótipo, criar a guarda em memória no projeto escolhido.
 */
export function NovaDespesa({ projetos, aoFechar, aoCriar }: { projetos: readonly Projeto[]; aoFechar: () => void; aoCriar: (projeto: Projeto, saida: Saida) => void }) {
  const hoje = hojeEmManaus();
  const competencias = competenciasParaEscolher(hoje);
  const [campos, setCampos] = useState<CamposDaNovaDespesa>({ ...VAZIA, competencia: competencias[1]?.value ?? competencias[0]!.value });
  const [erros, setErros] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const mudar = (parcial: Partial<CamposDaNovaDespesa>) => { setCampos((c) => ({ ...c, ...parcial })); if (Object.keys(erros).length) setErros({}); };
  const escolhido = projetos.find((p) => p.id === campos.projetoId) ?? null;

  const opcoesDeProjeto = projetos.map((p) => ({ value: p.id, label: p.nome, description: `${p.cliente.nome} · ${ROTULO_DA_EMPRESA[p.empresa]}`, icon: <FolderKanban /> }));
  const opcoesDeCategoria = CATEGORIAS_DA_SAIDA.map((c) => ({ value: c.id, label: c.rotulo, description: c.nota, icon: <Tag /> }));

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

  return <Dialog title="Nova despesa" icon={<Receipt size={20} />} onClose={aoFechar}
    description="Uma conta a pagar em Lançamentos, já vinculada ao projeto escolhido."
    footer={<Button type="submit" form="form-nova-despesa" icon={<Plus size={16} />}>Criar despesa</Button>}>
    <form ref={formRef} id="form-nova-despesa" className="ui-dialog-form" onSubmit={criar} noValidate>
      {Object.keys(erros).length ? <Alert tone="danger" title="Erro: confira os campos destacados." /> : null}
      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<FolderKanban />}>De qual projeto</Heading></div>
        <CampoDeMenu label="Projeto" required sempreComBusca dicaDaBusca="Buscar projeto ou cliente…" options={opcoesDeProjeto} value={campos.projetoId || undefined} icon={<FolderKanban />}
          placeholder="Escolha o projeto" error={erros.projetoId} onChange={(v) => mudar({ projetoId: v })}
          hint={escolhido ? <><Building2 size={12} aria-hidden="true" /> {escolhido.cliente.nome} · {ROTULO_DA_EMPRESA[escolhido.empresa]}. A despesa entra no centro de custo deste projeto.</> : "A despesa entra no centro de custo do projeto escolhido."} />
      </section>
      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<FileText />}>O que pagar</Heading></div>
        <div className="ui-dialog-grid">
          <CampoDeMenu label="Categoria" required options={opcoesDeCategoria} value={campos.categoria || undefined} icon={<Tag />} placeholder="Selecione a categoria" error={erros.categoria}
            onChange={(v) => mudar({ categoria: v as CamposDaNovaDespesa["categoria"] })} />
          <TextField label="Fornecedor ou favorecido" required maxLength={120} value={campos.favorecido} onChange={(e) => mudar({ favorecido: e.target.value })}
            placeholder="Ex.: Paulo Nascimento (técnico)" hint="Fornecedor, funcionário ou ajudante." error={erros.favorecido} />
        </div>
        <TextField label="Descrição" required maxLength={200} value={campos.descricao} onChange={(e) => mudar({ descricao: e.target.value })} placeholder="Ex.: Ajudante na instalação dos módulos" error={erros.descricao} />
        <div className="ui-dialog-grid">
          <CampoDeMenu label="Competência" required options={competencias} value={campos.competencia} icon={<CalendarDays />} hint="O mês do serviço ou do material." error={erros.competencia}
            onChange={(v) => mudar({ competencia: v })} />
          <DatePicker label="Vencimento" required value={campos.vencimento} onChange={(v) => mudar({ vencimento: v })} error={erros.vencimento}
            hint={campos.vencimento && campos.vencimento < hoje ? "Esta data já passou: a conta nasce vencida." : undefined} />
        </div>
        <CurrencyField label="Valor" required mascaraDeCentavos value={campos.valor} onValueChange={(v) => mudar({ valor: v })} error={erros.valor} />
        <TextareaField label="Observação" maxLength={2000} value={campos.observacao} onChange={(e) => mudar({ observacao: e.target.value })} placeholder="Ex.: pagar até o meio-dia; comprovante no grupo da equipe" />
      </section>
    </form>
  </Dialog>;
}

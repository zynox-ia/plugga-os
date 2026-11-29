"use client";

import { formasDoLancamento, type Lancamento } from "@plugga/shared";
import { Building2, CreditCard, FileText, FolderKanban, Landmark, Plus, Receipt, Tag, Truck, UserRound } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent, type ReactElement } from "react";

import { enviar } from "../../lib/clientes";
import { hojeEmManaus, ROTULO_DA_EMPRESA } from "../../lib/compras";
import { nomeDoCliente, type Projeto } from "../../lib/centro-de-custo";
import { categoriasDaSaida, contasDaEmpresa, ROTULO_DA_FORMA } from "../../lib/ficha-do-lancamento";
import { corpoDaNovaSaida, mensagemDoFormulario, novaSaidaVazia, type CamposDaNovaSaida } from "../../lib/novo-lancamento-do-projeto";
import { detalheDaConta } from "../../lib/configuracoes-do-financeiro";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import styles from "./centro-de-custo.module.css";
import { CampoTravado } from "./nova-entrada-do-projeto";
import { useOpcoesDoFinanceiro } from "./use-opcoes-do-financeiro";
import { Alert, Button, CurrencyField, DatePicker, Dialog, Heading, Skeleton, TextField, TextareaField } from "../ui";

type ErroDoFormulario = { mensagem: string; porCampo: Record<string, string> };

/** O projeto, quando travado na ficha, e a empresa dele vêm do projeto: um erro deles só pode aparecer no alerta. */
const CAMPOS_SEM_ENTRADA = ["empresa"] as const;
const CAMPOS_TRAVADOS = ["projetoId", "empresa"] as const;

const icone18 = (icone: ReactElement) => <span className={styles.icone18}>{icone}</span>;

/**
 * Nova saída a partir do centro de custo (pedido do André em 27/11/2026): o formulário de conta a pagar do Financeiro
 * com o projeto. Cria a conta de verdade (`POST /api/financeiro/lancamentos`, com o `projetoId`); ela nasce aberta e
 * segue para a aprovação da Gerente do Financeiro, como qualquer conta a pagar. Campos do Financeiro (B4): o
 * fornecedor é o do cadastro (funcionários e ajudantes entram como fornecedor pessoa física), a categoria é a do
 * plano de contas, e acrescentam-se conta corrente e forma de pagamento.
 *
 * Com `projeto` (a ficha do projeto), ele já vem escolhido e travado, com o cliente e a empresa, e o formulário se
 * chama "Nova saída", como o lado onde a conta aparece. Sem ele (o "Nova despesa" do topo da lista), a pessoa
 * escolhe o projeto entre os ativos das duas empresas, como o campo Projeto de Lançamentos.
 * Depois de criada, `aoCriar` recebe o lançamento e quem abriu o formulário recarrega do servidor.
 */
export function NovaDespesa({ projetos, projeto, aoFechar, aoCriar }: {
  /** Os projetos da lista, para mostrar o cliente de cada um no menu do "Nova despesa". */
  projetos?: readonly Projeto[];
  projeto?: Projeto;
  aoFechar: () => void;
  aoCriar: (lancamento: Lancamento) => void;
}) {
  const hoje = hojeEmManaus();
  const { leitura, tentarDeNovo } = useOpcoesDoFinanceiro();
  const [campos, setCampos] = useState<CamposDaNovaSaida>(() => novaSaidaVazia(projeto?.id));
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const mudar = (parcial: Partial<CamposDaNovaSaida>) => setCampos((c) => ({ ...c, ...parcial }));
  const e = (campo: string) => erro?.porCampo[campo];
  const opcoes = leitura.tipo === "pronto" ? leitura.opcoes : null;

  // O projeto escolhido e a empresa dele: da ficha, ou do menu (os ativos das duas empresas).
  const escolhido = useMemo(() => {
    if (projeto) return { id: projeto.id, empresa: projeto.empresa };
    const achado = opcoes?.projetos?.find((p) => p.id === campos.projetoId);
    return achado ? { id: achado.id, empresa: achado.empresa } : null;
  }, [projeto, opcoes, campos.projetoId]);
  const empresa = escolhido?.empresa ?? null;
  const focarErro = () => requestAnimationFrame(() => (formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>('[role="alert"]'))?.focus());

  const opcoesDeProjeto = (opcoes?.projetos ?? []).map((p) => {
    const cliente = projetos?.find((x) => x.id === p.id)?.cliente?.nome;
    return { value: p.id, label: p.nome, description: `${cliente ? `${cliente} · ` : ""}${ROTULO_DA_EMPRESA[p.empresa]}`, icon: icone18(<FolderKanban />) };
  });
  const categorias = opcoes ? categoriasDaSaida(opcoes, empresa).map((c) => ({ value: c.id, label: c.nome, description: c.codigo, icon: icone18(<Tag />), grupo: `${c.grupo.codigo} · ${c.grupo.nome}` })) : [];
  const fornecedores = (opcoes?.fornecedores ?? []).map((f) => ({ value: f.id, label: f.nome, icon: icone18(<Truck />) }));
  const contas = opcoes ? contasDaEmpresa(opcoes, empresa).map((c) => ({ value: c.id, label: c.nome, ...(detalheDaConta(c) ? { description: detalheDaConta(c) } : {}), icon: icone18(<Landmark />) })) : [];
  const formas = formasDoLancamento.map((f) => ({ value: f, label: ROTULO_DA_FORMA[f], icon: icone18(<CreditCard />) }));
  const semProjeto = empresa ? undefined : "Escolha o projeto primeiro";

  async function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const { corpo, porCampo } = corpoDaNovaSaida(campos, escolhido);
    const semEntrada = projeto ? CAMPOS_TRAVADOS : CAMPOS_SEM_ENTRADA;
    if (!corpo) { setErro({ mensagem: mensagemDoFormulario({ mensagem: "Confira os campos destacados.", porCampo }, semEntrada), porCampo }); focarErro(); return; }
    setEnviando(true); setErro(null);
    const r = await enviar<Lancamento>("/api/financeiro/lancamentos", "POST", corpo);
    setEnviando(false);
    if (r.ok) { aoCriar(r.dados); return; }
    setErro({ mensagem: mensagemDoFormulario(r.erro, semEntrada), porCampo: r.erro.porCampo });
    focarErro();
  }

  return <Dialog title={projeto ? "Nova saída" : "Nova despesa"} icon={<Receipt size={20} />} onClose={aoFechar}
    description={projeto ? "Uma conta a pagar em Lançamentos, já vinculada a este projeto." : "Uma conta a pagar em Lançamentos, já vinculada ao projeto escolhido."}
    footer={<Button type="submit" form="form-nova-despesa" icon={<Plus size={16} />} disabled={enviando || leitura.tipo !== "pronto"}>{enviando ? "Criando…" : projeto ? "Criar saída" : "Criar despesa"}</Button>}>
    {leitura.tipo === "lendo" ? <Skeleton label="Carregando as opções do Financeiro" /> : leitura.tipo === "erro"
      ? <Alert tone="danger" title="Erro: não deu para carregar as opções do Financeiro."><Button variant="secondary" size="sm" onClick={tentarDeNovo}>Tentar de novo</Button></Alert>
      : <form ref={formRef} id="form-nova-despesa" className="ui-dialog-form" onSubmit={(ev) => void criar(ev)} noValidate>
        {erro ? <Alert tone="danger" title={`Erro: ${erro.mensagem}`} /> : null}
        <section className="ui-dialog-section">
          <div className="ui-dialog-section-header"><Heading as="h3" icon={<FolderKanban />}>De qual projeto</Heading></div>
          {projeto ? <>
            <div className="ui-dialog-grid">
              <CampoTravado rotulo="Cliente" icone={<UserRound size={15} aria-hidden="true" />}>{nomeDoCliente(projeto)}</CampoTravado>
              <CampoTravado rotulo="Empresa" icone={<Building2 size={15} aria-hidden="true" />}>{ROTULO_DA_EMPRESA[projeto.empresa]}</CampoTravado>
            </div>
            <CampoTravado rotulo="Projeto" icone={<FolderKanban size={15} aria-hidden="true" />}>{projeto.nome}</CampoTravado>
          </> : <CampoDeMenu label="Projeto" required sempreComBusca dicaDaBusca="Buscar projeto ou cliente…" options={opcoesDeProjeto} value={campos.projetoId || undefined} icon={icone18(<FolderKanban />)}
            placeholder="Escolha o projeto" error={e("projetoId")}
            onChange={(v) => { const nova = opcoes?.projetos?.find((p) => p.id === v)?.empresa; mudar(nova !== empresa ? { projetoId: v, categoriaId: "", contaCorrenteId: "" } : { projetoId: v }); }} />}
        </section>
        <section className="ui-dialog-section">
          <div className="ui-dialog-section-header"><Heading as="h3" icon={<FileText />}>O que pagar</Heading></div>
          <div className="ui-dialog-grid">
            <CampoDeMenu label="Categoria" required sempreComBusca dicaDaBusca="Buscar categoria…" options={categorias} value={campos.categoriaId || undefined} icon={icone18(<Tag />)}
              placeholder={semProjeto ?? "Selecione a categoria"} disabled={!empresa} error={e("categoriaId")} onChange={(v) => mudar({ categoriaId: v })} />
            <CampoDeMenu label="Fornecedor ou favorecido" required sempreComBusca dicaDaBusca="Buscar fornecedor…" options={fornecedores} value={campos.fornecedorId || undefined} icon={icone18(<Truck />)}
              placeholder="Selecione o fornecedor" error={e("fornecedorId")} onChange={(v) => mudar({ fornecedorId: v })} />
          </div>
          <TextField label="Descrição" required maxLength={200} value={campos.descricao} onChange={(ev) => mudar({ descricao: ev.target.value })} placeholder="Ex.: Ajudante na instalação dos módulos" error={e("descricao")} />
          <div className="ui-dialog-grid">
            <CurrencyField label="Valor" required mascaraDeCentavos value={campos.valor} onValueChange={(v) => mudar({ valor: v })} error={e("valor")} />
            {/* Só o aviso do vencimento passado aparece; a dica fixa do campo, não (padrão das Notas). */}
            <div className={styles.semAjuda}><DatePicker label="Vencimento" required value={campos.vencimento} onChange={(v) => mudar({ vencimento: v })} error={e("vencimento")}
              hint={campos.vencimento && campos.vencimento < hoje ? "Esta data já passou: a conta nasce vencida." : ""} /></div>
          </div>
          <div className="ui-dialog-grid">
            <CampoDeMenu label="Forma de pagamento" required options={formas} value={campos.forma || undefined} icon={icone18(<CreditCard />)} placeholder="Selecione" error={e("forma")}
              onChange={(v) => mudar({ forma: v as CamposDaNovaSaida["forma"] })} />
            <CampoDeMenu label="Conta corrente" required options={contas} value={campos.contaCorrenteId || undefined} icon={icone18(<Landmark />)}
              placeholder={semProjeto ?? "Selecione a conta"} disabled={!empresa} error={e("contaCorrenteId")} onChange={(v) => mudar({ contaCorrenteId: v })} />
          </div>
          <TextareaField label="Observação" maxLength={2000} value={campos.observacao} onChange={(ev) => mudar({ observacao: ev.target.value })} placeholder="Ex.: pagar até o meio-dia; comprovante no grupo da equipe" error={e("observacao")} />
        </section>
      </form>}
  </Dialog>;
}

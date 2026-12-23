import {
  acoesDoNivel,
  acoesDoRecurso,
  acoesConcedidas,
  alcancaTela,
  departamentos as todasAsAreas,
  papelDoAcesso,
  podeNoRecurso,
  recursosDoDepartamento,
  telaDoRecurso,
  telasPorDepartamento,
  type AcaoDeRecurso,
  type Acesso,
  type AcessoADepartamento,
  type Departamento,
  type MembroDaEquipe,
  type NivelDeDepartamento,
  type PapelDaEquipe,
  type Recurso,
  type Tela,
} from "@plugga/shared";

import { diaDaPessoa, horaDaPessoa } from "./fuso.ts";
import { DEPARTAMENTOS, ROTULO_DO_PAPEL } from "./organizacao.ts";

/** Regras da aba Equipe (Figma 04A e 04B), puras: o que se lê, o que se muda e o que mudou. */

export type NivelDeArea = NivelDeDepartamento | "nenhum";
export const NIVEIS: readonly { valor: NivelDeArea; rotulo: string }[] = [
  { valor: "nenhum", rotulo: "Sem acesso" },
  { valor: "leitura", rotulo: "Ver" },
  { valor: "membro", rotulo: "Editar" },
  { valor: "gerente", rotulo: "Gerir" },
];
export const rotuloDoNivel = (nivel: NivelDeArea): string => NIVEIS.find((item) => item.valor === nivel)!.rotulo;

export const nomeDaArea = (area: Departamento): string => DEPARTAMENTOS.find((item) => item.id === area)?.label ?? area;

/** Os papéis do cartão "Papéis", na ordem do desenho. */
export const PAPEIS: readonly { papel: PapelDaEquipe; descricao: string }[] = [
  { papel: "admin", descricao: "Tudo, inclusive equipe e cobrança" },
  { papel: "gerente", descricao: "Cria, edita e aprova nas áreas liberadas" },
  { papel: "membro", descricao: "Cria e edita nas áreas liberadas" },
  { papel: "leitura", descricao: "Só visualiza as áreas liberadas" },
];

/** O desenvolvedor tem tudo o que o administrador tem: conta junto. */
export const contarPapel = (membros: readonly MembroDaEquipe[], papel: PapelDaEquipe): number =>
  membros.filter((membro) => membro.status === "active" && membro.tipo !== "agente_ia"
    && (papel === "admin" ? membro.acesso.plataforma !== null : papelDoAcesso(membro.acesso) === papel)).length;

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
export const pessoas = (n: number): string => plural(n, "pessoa", "pessoas");

/** "5 pessoas e 1 convite pendente". */
export function resumoDaEquipe(membros: readonly MembroDaEquipe[]): string {
  const agentes = membros.filter((m) => m.tipo === "agente_ia").length;
  const convites = membros.filter((m) => m.status === "invited").length;
  const partes = [pessoas(membros.length - agentes - convites)];
  if (convites > 0) partes.push(plural(convites, "convite pendente", "convites pendentes"));
  if (agentes > 0) partes.push(plural(agentes, "agente de IA", "agentes de IA"));
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : partes[0]!;
}

export const filtrosDaEquipe = ["todos", "ativos", "convites", "inativos"] as const;
export type FiltroDaEquipe = (typeof filtrosDaEquipe)[number];
const STATUS_DO_FILTRO = { ativos: "active", convites: "invited", inativos: "disabled" } as const;

export function filtrarEquipe(membros: readonly MembroDaEquipe[], filtro: FiltroDaEquipe, busca = ""): MembroDaEquipe[] {
  const simples = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const termo = simples(busca.trim());
  return membros.filter((m) => (filtro === "todos" || m.status === STATUS_DO_FILTRO[filtro])
    && (!termo || simples(m.name).includes(termo) || simples(m.email).includes(termo)))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

// ---------------------------------------------------------------- textos

/** "Hoje, 09:12", "Ontem, 18:05", "12/12, 14:30" e, de outro ano, "12/12/2025". No relógio de quem lê. */
export function quando(iso: string, agora: Date = new Date()): string {
  const dia = diaDaPessoa(iso);
  const hoje = diaDaPessoa(agora.toISOString());
  const ontem = diaDaPessoa(new Date(agora.getTime() - 86_400_000).toISOString());
  const [ano, mes, numero] = dia.split("-");
  if (dia === hoje) return `Hoje, ${horaDaPessoa(iso)}`;
  if (dia === ontem) return `Ontem, ${horaDaPessoa(iso)}`;
  return ano === hoje.slice(0, 4) ? `${numero}/${mes}, ${horaDaPessoa(iso)}` : `${numero}/${mes}/${ano}`;
}

/** "agora", "há 5 minutos", "há 3 horas", "há 2 dias". */
export function haQuanto(iso: string, agora: Date = new Date()): string {
  const minutos = Math.floor((agora.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutos < 1) return "agora";
  if (minutos < 60) return `há ${plural(minutos, "minuto", "minutos")}`;
  if (minutos < 1_440) return `há ${plural(Math.floor(minutos / 60), "hora", "horas")}`;
  return `há ${plural(Math.floor(minutos / 1_440), "dia", "dias")}`;
}

/** "03/2025". */
export const mesEAno = (iso: string): string => diaDaPessoa(iso).slice(0, 7).split("-").reverse().join("/");

/** "02/11, por Ana Lima". */
export function inativoDesde(inativo: NonNullable<MembroDaEquipe["inativo"]>, agora: Date = new Date()): string {
  const dia = quando(inativo.desde, agora).split(",")[0]!;
  return inativo.por ? `${dia}, por ${inativo.por}` : dia;
}

/** O que a faixa do convite diz sobre o link. */
export function validadeDoConvite(convite: MembroDaEquipe["convite"], agora: Date = new Date()): string {
  if (!convite) return "O link deste convite não vale mais. Reenvie para a pessoa receber outro.";
  if (new Date(convite.expiraEm) <= agora) return "O link deste convite venceu. Reenvie para a pessoa receber outro.";
  const [, mes, dia] = diaDaPessoa(convite.expiraEm).split("-");
  return `O link vale até ${dia}/${mes}, às ${horaDaPessoa(convite.expiraEm)}. Se a pessoa não encontrar o e-mail, reenvie.`;
}

export function areasDoAcesso(acesso: Acesso): string {
  if (acesso.plataforma !== null || acesso.departamentos.length === todasAsAreas.length) return "Todas as áreas";
  return todasAsAreas.filter((area) => entradaDa(acesso, area)).map(nomeDaArea).join(", ") || "Nenhuma área";
}

/** "Leitura em Eletromobilidade", para a caixa de reativar. */
export const resumoDoAcesso = (acesso: Acesso): string => {
  const areas = areasDoAcesso(acesso);
  return `${ROTULO_DO_PAPEL[papelDoAcesso(acesso)]} em ${areas === "Todas as áreas" ? "todas as áreas" : areas}`;
};

export const primeiroNome = (nome: string): string => nome.trim().split(/\s+/)[0] ?? nome;

// ---------------------------------------------------------------- mudar o acesso

export const entradaDa = (acesso: Acesso, area: Departamento): AcessoADepartamento | undefined =>
  acesso.departamentos.find((entrada) => entrada.departamento === area);

export const nivelDaArea = (acesso: Acesso, area: Departamento): NivelDeArea =>
  acesso.plataforma !== null ? "gerente" : entradaDa(acesso, area)?.nivel ?? "nenhum";

const telasDa = (entrada: AcessoADepartamento): readonly Tela[] => entrada.telas ?? telasPorDepartamento[entrada.departamento];

/** Nada além do que quem concede tem: para o gestor, a API recusaria o excesso. */
function noAlcanceDe(ator: Acesso, entrada: AcessoADepartamento): AcessoADepartamento {
  if (ator.plataforma !== null) return entrada;
  const nova: AcessoADepartamento = { ...entrada, telas: telasDa(entrada).filter((tela) => alcancaTela(ator, tela)) };
  return recursosDoDepartamento(entrada.departamento).reduce((atual, recurso) => {
    const acoes = acoesConcedidas(atual, recurso);
    const cabem = acoes.filter((acao) => podeNoRecurso(ator, recurso, acao));
    return cabem.length === acoes.length ? atual : comPermissao(atual, recurso, cabem);
  }, nova);
}

/** Troca as ações de um recurso; igual ao padrão do nível, a personalização sai. */
function comPermissao(entrada: AcessoADepartamento, recurso: Recurso, acoes: AcaoDeRecurso[]): AcessoADepartamento {
  const { permissoes: antes = {}, ...resto } = entrada;
  const permissoes = { ...antes };
  const padrao = acoesDoNivel(entrada.nivel, recurso);
  if (padrao.length === acoes.length && padrao.every((acao) => acoes.includes(acao))) delete permissoes[recurso];
  else permissoes[recurso] = acoesDoRecurso(recurso, entrada.nivel).filter((acao) => acoes.includes(acao));
  return Object.keys(permissoes).length > 0 ? { ...resto, permissoes } : resto;
}

const trocarEntrada = (acesso: Acesso, area: Departamento, entrada: AcessoADepartamento | null): Acesso => ({
  plataforma: null,
  departamentos: todasAsAreas.flatMap((id) => {
    const atual = id === area ? entrada : entradaDa(acesso, id);
    return atual ? [atual] : [];
  }),
});

/** Desfaz o que mudou numa área: ela volta como estava antes. */
export const devolverArea = (acesso: Acesso, antes: Acesso, area: Departamento): Acesso => trocarEntrada(acesso, area, entradaDa(antes, area) ?? null);

/** Muda o nível da área. As telas liberadas ficam; a personalização das ações recomeça no padrão do nível. */
export function mudarNivel(acesso: Acesso, area: Departamento, nivel: NivelDeArea, ator: Acesso): Acesso {
  if (nivel === "nenhum") return trocarEntrada(acesso, area, null);
  const telas = entradaDa(acesso, area)?.telas ?? [...telasPorDepartamento[area]];
  return trocarEntrada(acesso, area, noAlcanceDe(ator, { departamento: area, nivel, telas }));
}

/** O papel vale para todas as áreas liberadas; administrador e desenvolvedor não têm áreas. */
export function mudarPapel(acesso: Acesso, papel: PapelDaEquipe, ator: Acesso): Acesso {
  if (papel === "admin" || papel === "desenvolvedor") return { plataforma: papel, departamentos: [] };
  if (acesso.plataforma === null && acesso.departamentos.length > 0 && papelDoAcesso(acesso) === papel) return acesso;
  return acesso.departamentos.reduce((atual, { departamento }) => mudarNivel(atual, departamento, papel, ator), { plataforma: null, departamentos: acesso.departamentos } as Acesso);
}

export type AcaoNaTabela = "ver" | AcaoDeRecurso;
export const ACOES_NA_TABELA: readonly { acao: AcaoNaTabela; rotulo: string }[] = [
  { acao: "ver", rotulo: "Ver" },
  { acao: "criar", rotulo: "Criar" },
  { acao: "editar", rotulo: "Editar" },
  { acao: "excluir", rotulo: "Excluir" },
];

/** Se a caixa existe naquele recurso e nível. "Ver" da configuração dos pipelines é ver os pipelines. */
export const acaoExiste = (recurso: Recurso, acao: AcaoNaTabela, nivel: NivelDeDepartamento): boolean =>
  acao === "ver" ? recurso === telaDoRecurso(recurso) : acoesDoRecurso(recurso, nivel).includes(acao);

export function temPermissao(entrada: AcessoADepartamento, recurso: Recurso, acao: AcaoNaTabela): boolean {
  return acao === "ver" ? telasDa(entrada).includes(telaDoRecurso(recurso)) : acoesConcedidas(entrada, recurso).includes(acao);
}

/** Marca ou desmarca uma caixa. Criar, editar e excluir pedem ver; sem ver, saem todas. */
export function mudarPermissao(acesso: Acesso, area: Departamento, recurso: Recurso, acao: AcaoNaTabela, ligada: boolean): Acesso {
  const entrada = entradaDa(acesso, area);
  if (!entrada) return acesso;
  const tela = telaDoRecurso(recurso);
  const comTela = (ligar: boolean): AcessoADepartamento => ({
    ...entrada, telas: telasPorDepartamento[area].filter((id) => (id === tela ? ligar : telasDa(entrada).includes(id))),
  });
  if (acao === "ver") {
    // Religar a tela devolve o padrão do nível, e não a personalização que tinha antes.
    const nova = comTela(ligada);
    return trocarEntrada(acesso, area, comPermissao(nova, recurso, acoesDoNivel(nova.nivel, recurso)));
  }
  const atuais = acoesConcedidas(entrada, recurso);
  const via = temPermissao(entrada, recurso, "ver");
  const acoes = ligada ? [...atuais, acao] : atuais.filter((item) => item !== acao);
  return trocarEntrada(acesso, area, comPermissao(via ? entrada : comTela(true), recurso, via ? acoes : [acao]));
}

export const personalizada = (entrada: AcessoADepartamento | undefined): boolean => entrada !== undefined
  && (Object.keys(entrada.permissoes ?? {}).length > 0 || telasDa(entrada).length < telasPorDepartamento[entrada.departamento].length);

// ---------------------------------------------------------------- o que mudou

export type Mudanca = { chave: string; titulo: string; detalhe: string; de: string; para: string; frase: string };

/** As diferenças entre dois acessos, para a faixa "não salva" e para a revisão. */
export function mudancasDoAcesso(antes: Acesso, depois: Acesso): Mudanca[] {
  if (depois.plataforma !== antes.plataforma) {
    const de = ROTULO_DO_PAPEL[papelDoAcesso(antes)];
    const para = ROTULO_DO_PAPEL[papelDoAcesso(depois)];
    const papel: Mudanca = { chave: "papel", titulo: "Papel", detalhe: "O que a pessoa pode fazer no sistema", de, para, frase: `Papel passa de ${de} para ${para}.` };
    if (depois.plataforma !== null) return [papel];
    return [papel, ...depois.departamentos.map(({ departamento, nivel }) => mudancaDeNivel(departamento, "nenhum", nivel))];
  }
  return todasAsAreas.flatMap((area) => {
    const velha = entradaDa(antes, area);
    const nova = entradaDa(depois, area);
    const mudouONivel = velha?.nivel !== nova?.nivel;
    const nivel = mudouONivel ? [mudancaDeNivel(area, velha?.nivel ?? "nenhum", nova?.nivel ?? "nenhum")] : [];
    if (!nova) return nivel;
    // Com outro nível, o que se compara é o padrão dele: o resto já está dito em "Ver → Gerir".
    const base: AcessoADepartamento = mudouONivel ? { departamento: area, nivel: nova.nivel, ...(velha?.telas ? { telas: velha.telas } : {}) } : velha!;
    return [...nivel, ...recursosDoDepartamento(area).flatMap((recurso) => ACOES_NA_TABELA.flatMap(({ acao, rotulo }) => {
      if (!acaoExiste(recurso, acao, nova.nivel)) return [];
      const tinha = temPermissao(base, recurso, acao);
      const tem = temPermissao(nova, recurso, acao);
      if (tinha === tem) return [];
      const nome = RECURSOS[recurso].nome;
      return [{ chave: `${recurso}.${acao}`, titulo: `${nomeDaArea(area)} · ${nome}`, detalhe: `Permissão de ${rotulo.toLowerCase()}`, de: tinha ? "Sim" : "Não", para: tem ? "Sim" : "Não",
        frase: tem ? `${nome} passa a permitir ${rotulo}.` : `${nome} deixa de permitir ${rotulo}.` }];
    }))];
  });
}

function mudancaDeNivel(area: Departamento, de: NivelDeArea, para: NivelDeArea): Mudanca {
  const nome = nomeDaArea(area);
  return { chave: area, titulo: nome, detalhe: "Acesso à área", de: rotuloDoNivel(de), para: rotuloDoNivel(para), frase: `${nome} passa de ${rotuloDoNivel(de)} para ${rotuloDoNivel(para)}.` };
}

/** O nome e a frase curta de cada recurso na tabela de permissões. */
export const RECURSOS: Record<Recurso, { nome: string; descricao: string }> = {
  "crm.pipelines": { nome: "Pipelines", descricao: "Leads e movimentação de cards" },
  "crm.clientes": { nome: "Clientes", descricao: "Cadastro, contatos e anotações" },
  "crm.propostas": { nome: "Propostas", descricao: "Valores, versões e envio" },
  "crm.contratos": { nome: "Contratos", descricao: "Assinatura e anexos" },
  "crm.configuracao": { nome: "Configurar pipelines", descricao: "Criar etapas e regras, no nível Gerir" },
  "energia-opm.ciclos": { nome: "Ciclos mensais", descricao: "Fechamento e relatório do mês" },
  "energia-opm.auditoria": { nome: "Auditoria de faturas", descricao: "Conferência e contestações" },
  "energia-opm.migracao": { nome: "Migração", descricao: "Entrada no Mercado Livre" },
  "energia-opm.relatorios": { nome: "Relatórios de economia", descricao: "Resultado por cliente" },
  "energia-opm.demanda": { nome: "Demanda contratada", descricao: "Acompanhamento da demanda" },
  "energia-opm.protocolos": { nome: "Protocolos", descricao: "Pedidos na distribuidora" },
  "produto-tecnologia.pluggamob": { nome: "PluggaMob", descricao: "Aplicativo de recarga" },
  "produto-tecnologia.eletropostos": { nome: "Eletropostos", descricao: "EV Point e equipamentos" },
  "produto-tecnologia.recargas": { nome: "Recargas", descricao: "Sessões e consumo" },
  "produto-tecnologia.parceiros": { nome: "Parceiros", descricao: "Locais e contratos" },
  "produto-tecnologia.dashboards": { nome: "Dashboards", descricao: "Números do produto" },
  "financeiro.pagar": { nome: "Contas a pagar", descricao: "Despesas, aprovação e pagamento" },
  "financeiro.receber": { nome: "Contas a receber", descricao: "Cobranças e recebimentos" },
  "financeiro.conciliacao": { nome: "Conciliação", descricao: "Extrato e lançamentos" },
  "financeiro.fiscal": { nome: "Notas fiscais", descricao: "Registro, correção e baixa" },
  "financeiro.relatorios": { nome: "Relatórios", descricao: "Painéis e exportação" },
  "financeiro.centro-de-custo": { nome: "Centro de custo", descricao: "Resultado por projeto" },
  "suprimentos.compras": { nome: "Compras", descricao: "Pedidos e cotações" },
  "suprimentos.fornecedores": { nome: "Fornecedores", descricao: "Cadastro e dados de pagamento" },
  "suprimentos.estoque": { nome: "Estoque", descricao: "Itens e movimentações" },
  "engenharia-obras.obras": { nome: "Obras", descricao: "Marcos, prazos e documentos" },
  "engenharia-obras.projetos": { nome: "Projetos elétricos", descricao: "Projetos e revisões" },
  "engenharia-obras.os": { nome: "Ordens de serviço", descricao: "Abertura e acompanhamento" },
  "engenharia-obras.instalacoes": { nome: "Instalações", descricao: "Serviço em campo" },
  "engenharia-obras.manutencao": { nome: "Manutenção", descricao: "Corretiva e preventiva" },
  "engenharia-obras.visitas": { nome: "Visitas técnicas", descricao: "Agenda e laudo" },
  "engenharia-obras.usinas": { nome: "Usinas", descricao: "Cadastro e monitoramento" },
  "engenharia-obras.relatorios": { nome: "Relatórios de campo", descricao: "Fotos e aceite" },
  "engenharia-obras.protocolos": { nome: "Protocolos", descricao: "Pedidos na distribuidora" },
};

/**
 * A confirmação nasce onde estava o gatilho: o segundo clique de um clique duplo cairia no botão vermelho sem a pessoa ler.
 * `detail` conta os cliques seguidos (no teclado é 0).
 */
export const soNoPrimeiroClique = (acao: () => void) => (evento: { detail: number }): void => {
  if (evento.detail <= 1) acao();
};

/** O aviso do reenvio que falhou: 404 é o convite cancelado (ou a pessoa removida) em outro lugar, não o e-mail. */
export function avisoDaFalhaDoReenvio(falha: unknown, alvo: Pick<MembroDaEquipe, "status" | "email" | "name">): { titulo: string; texto: string } {
  if ((falha as { status?: unknown } | null)?.status !== 404) return { titulo: "O e-mail não saiu", texto: falha instanceof Error ? falha.message : "Não foi possível concluir. Tente de novo." };
  return alvo.status === "invited"
    ? { titulo: "O convite não existe mais", texto: `O convite de ${alvo.email} foi cancelado. Você pode convidar de novo.` }
    : { titulo: "A pessoa não está mais na equipe", texto: `${alvo.name} já foi removida.` };
}

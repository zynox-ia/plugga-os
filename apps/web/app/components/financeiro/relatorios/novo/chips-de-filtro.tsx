"use client";

import { rotulosDasSituacoesDoRelatorio, type SituacaoDoRelatorio } from "@plugga/shared";
import { Check, FolderOpen, Landmark, Layers, ListFilter, Plus, Search, Tag, Truck, UserRound, X, type LucideIcon } from "lucide-react";
import { useId, useMemo, useState } from "react";

import {
  opcoesDeCategoria, opcoesDeGrupo, opcoesDePessoaOuCoisa, situacoesPermitidas, type OpcaoDeLista,
} from "../../../../lib/relatorios-filtros";
import { chipsDoTipo, ROTULO_DO_CHIP, semOChip, textoDoChip, type ChipDeFiltro, type ErrosDaJanela } from "../../../../lib/relatorios-novo";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/shadcn/popover";
import estilos from "./chips-de-filtro.module.css";
import type { ListaDeOpcoes } from "./use-opcoes-do-relatorio";
import type { EstadoDoRascunho } from "./use-rascunho-do-relatorio";

const ICONE_DO_CHIP: Readonly<Record<ChipDeFiltro, LucideIcon>> = {
  projeto: FolderOpen, categoria: Tag, cliente: UserRound, fornecedor: Truck, conta: Landmark, situacao: ListFilter, grupo: Layers,
};
const LISTA_DO_CHIP: Partial<Record<ChipDeFiltro, ListaDeOpcoes>> = { cliente: "clientes", fornecedor: "fornecedores", projeto: "projetos", conta: "contas" };
const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

/**
 * Os filtros do passo 2 (Figma 07H e 07N): os que já têm valor viram chips cheios com o "x"; os que faltam, chips tracejados com
 * "+". Cada chip abre uma lista com busca e caixas de seleção (a Situação, uma escolha só). As opções vêm do cadastro pela API:
 * centros de custo, categorias, clientes, fornecedores e bancos, nada fixo. Passando do teto de 500, a busca é no servidor.
 */
export function ChipsDeFiltro({ estado, dialogo, desabilitado, erros }: { estado: EstadoDoRascunho; dialogo: HTMLElement | null; desabilitado: boolean; erros: ErrosDaJanela }) {
  const { rascunho, busca } = estado;
  const [aberto, setAberto] = useState<{ chip: ChipDeFiltro; comoAtivo: boolean } | null>(null);
  const { ativos, disponiveis, bloqueados } = chipsDoTipo(rascunho.modelo, rascunho.filtros);
  // O chip que está com a lista aberta fica onde estava até a lista fechar: marcar a primeira opção não o tira da mão.
  const emAberto = aberto?.chip;
  const ativosNaLinha = ativos.filter((chip) => !(chip === emAberto && !aberto?.comoAtivo))
    .concat(emAberto && aberto?.comoAtivo && !ativos.includes(emAberto) ? [emAberto] : []).sort((a, b) => ordem(a) - ordem(b));
  const disponiveisNaLinha = disponiveis.filter((chip) => !(chip === emAberto && aberto?.comoAtivo))
    .concat(emAberto && !aberto?.comoAtivo && ativos.includes(emAberto) ? [emAberto] : []).sort((a, b) => ordem(a) - ordem(b));
  const aoAbrir = (chip: ChipDeFiltro, comoAtivo: boolean) => (valor: boolean) => setAberto(valor ? { chip, comoAtivo } : (atual) => (atual?.chip === chip ? null : atual));

  const painel = (chip: ChipDeFiltro) => <PainelDoChip chip={chip} estado={estado} aoFechar={() => setAberto(null)} />;
  const textoAtivo = (chip: ChipDeFiltro) => textoDoChip(chip, rascunho.filtros, busca.nomes, rotulosDasSituacoesDoRelatorio);
  const mensagens = [...CHIPS_COM_ERRO].filter((chip) => erros[chip]);

  return <div className={estilos.area}>
    {ativosNaLinha.length ? <div className={estilos.linha}>
      {ativosNaLinha.map((chip) => {
        const Icone = ICONE_DO_CHIP[chip];
        return <span key={chip} className={estilos.ativo} data-erro={erros[chip] ? "true" : undefined}>
          <Popover open={aberto?.chip === chip} onOpenChange={aoAbrir(chip, true)}>
            <PopoverTrigger asChild>
              <button type="button" className={estilos.ativoTexto} disabled={desabilitado} aria-label={`Editar o filtro ${textoAtivo(chip)}`}>
                <Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{textoAtivo(chip)}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent container={dialogo} className={estilos.painel} align="start" aria-label={ROTULO_DO_CHIP[chip]}>{painel(chip)}</PopoverContent>
          </Popover>
          <button type="button" className={estilos.remover} disabled={desabilitado} aria-label={`Tirar o filtro ${ROTULO_DO_CHIP[chip]}`}
            onClick={() => estado.mudarFiltros(semOChip(rascunho.filtros, chip))}><X size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
        </span>;
      })}
    </div> : null}
    <div className={estilos.linha}>
      {disponiveisNaLinha.map((chip) => <Popover key={chip} open={aberto?.chip === chip} onOpenChange={aoAbrir(chip, false)}>
        <PopoverTrigger asChild>
          <button type="button" className={estilos.tracejado} disabled={desabilitado} data-erro={erros[chip] ? "true" : undefined}>
            <Plus size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{ROTULO_DO_CHIP[chip]}
          </button>
        </PopoverTrigger>
        <PopoverContent container={dialogo} className={estilos.painel} align="start" aria-label={ROTULO_DO_CHIP[chip]}>{painel(chip)}</PopoverContent>
      </Popover>)}
      {bloqueados.map((chip) => <button key={chip} type="button" className={estilos.tracejado} disabled title="Escolha Vencimento ou Competência em “Contar pela data de” para filtrar pela situação.">
        <Plus size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{ROTULO_DO_CHIP[chip]}
      </button>)}
    </div>
    {mensagens.map((chip) => <span key={chip} className={estilos.erro} role="alert">{ROTULO_DO_CHIP[chip]}: {erros[chip]}</span>)}
  </div>;
}

const ORDEM: readonly ChipDeFiltro[] = ["projeto", "grupo", "categoria", "cliente", "fornecedor", "conta", "situacao"];
const ordem = (chip: ChipDeFiltro) => ORDEM.indexOf(chip);
const CHIPS_COM_ERRO: readonly ChipDeFiltro[] = ORDEM;

/** A lista de um chip: busca e opções com caixa de seleção; Situação é uma escolha só. */
function PainelDoChip({ chip, estado, aoFechar }: { chip: ChipDeFiltro; estado: EstadoDoRascunho; aoFechar: () => void }) {
  const { rascunho, busca, conhecidas } = estado;
  const { filtros, modelo } = rascunho;
  const idDaBusca = useId();
  const [texto, setTexto] = useState("");
  const lista = LISTA_DO_CHIP[chip];
  const truncada = lista !== undefined && conhecidas[lista].total > conhecidas[lista].itens.length;

  const opcoes: OpcaoDeLista[] = useMemo(() => {
    if (chip === "situacao") return situacoesPermitidas(modelo, filtros).map((value: SituacaoDoRelatorio) => ({ value, label: rotulosDasSituacoesDoRelatorio[value] }));
    if (chip === "grupo") return opcoesDeGrupo(conhecidas.plano, modelo, filtros);
    if (chip === "categoria") return opcoesDeCategoria(conhecidas.plano, modelo, filtros);
    const itens = opcoesDePessoaOuCoisa(busca.achados[lista!] ?? conhecidas[lista!].itens, filtros);
    // O que o relatório já guarda e a lista (ou a busca) não traz continua na lista, marcado e com o nome.
    const faltam = ((filtros[chip as "cliente"] ?? []) as string[]).filter((id) => !itens.some((item) => item.value === id) && busca.nomes.has(id));
    return [...itens, ...faltam.map((id) => ({ value: id, label: busca.nomes.get(id)! }))];
  }, [chip, modelo, filtros, conhecidas, busca.achados, busca.nomes, lista]);

  const marcados: readonly string[] = chip === "situacao" ? (filtros.situacao ? [filtros.situacao] : []) : ((filtros[chip as "cliente"] ?? []) as string[]);
  const visiveis = truncada || !texto.trim() ? opcoes : opcoes.filter((opcao) => normalizar(opcao.label).includes(normalizar(texto.trim())));
  const comBusca = chip !== "situacao";

  function alternar(valor: string) {
    if (chip === "situacao") { estado.mudarFiltros({ situacao: marcados.includes(valor) ? undefined : (valor as SituacaoDoRelatorio) }); aoFechar(); return; }
    const proximos = marcados.includes(valor) ? marcados.filter((v) => v !== valor) : [...marcados, valor];
    estado.mudarFiltros({ [chip]: proximos });
  }

  const carregando = !estado.busca.opcoes;
  return <div className={estilos.conteudo}>
    {comBusca ? <label className={estilos.busca} htmlFor={idDaBusca}>
      <Search size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
      <input id={idDaBusca} type="search" autoComplete="off" maxLength={100} placeholder={`Buscar ${ROTULO_DO_CHIP[chip].toLocaleLowerCase("pt-BR")}…`} value={texto}
        onChange={(e) => { setTexto(e.target.value); if (truncada) busca.buscar(lista!, e.target.value); }} />
    </label> : null}
    <ul className={estilos.opcoes} role={chip === "situacao" ? "listbox" : "group"} aria-label={ROTULO_DO_CHIP[chip]}>
      {carregando ? <li className={estilos.aviso}>{estado.busca.leitura.estado === "erro" ? "Não deu para carregar a lista." : "Carregando…"}</li> : null}
      {!carregando && busca.buscando === lista && lista ? <li className={estilos.aviso}>Buscando…</li> : null}
      {!carregando && busca.buscando !== lista && visiveis.length === 0 ? <li className={estilos.aviso}>Nenhuma opção{texto.trim() ? " com esse nome" : ""}.</li> : null}
      {!carregando ? visiveis.map((opcao) => {
        const marcado = marcados.includes(opcao.value);
        return <li key={opcao.value}>
          <button type="button" className={estilos.opcao} role={chip === "situacao" ? "option" : "checkbox"} aria-selected={chip === "situacao" ? marcado : undefined}
            aria-checked={chip === "situacao" ? undefined : marcado} onClick={() => alternar(opcao.value)}>
            <span className={estilos.caixa} data-marcada={marcado ? "true" : undefined} aria-hidden="true">{marcado ? <Check size={12} strokeWidth={2} absoluteStrokeWidth /> : null}</span>
            <span className={estilos.nome}>{opcao.label}</span>
          </button>
        </li>;
      }) : null}
    </ul>
    {marcados.length && chip !== "situacao" ? <div className={estilos.rodape}>
      <span>{marcados.length === 1 ? "1 marcado" : `${marcados.length} marcados`}</span>
      <button type="button" onClick={() => estado.mudarFiltros(semOChip(filtros, chip))}>Limpar</button>
    </div> : null}
  </div>;
}

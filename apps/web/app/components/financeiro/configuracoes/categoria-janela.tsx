"use client";

import { naturezasDeCategoria, type CategoriaEditada, type CategoriaFinanceira, type CompanyKey, type GrupoDeCategoria } from "@plugga/shared";
import { ArrowDown, ArrowUp, Building2, Check, FileText, FolderOpen, Hash, Lock, Pencil, Plus, Tag } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { camposDaCategoria, categoriaDasTarifas, codigoDaNova, corpoDaCategoria, ROTULO_DA_NATUREZA, type CamposDaCategoria, type ErrosDe } from "../../../lib/cadastros-do-financeiro";
import { enviar } from "../../../lib/clientes";
import { ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { ICONE_DA_NATUREZA } from "../partes";
import estilos from "./configuracoes.module.css";
import { CartoesDeEscolha, Chave, EMPRESAS, Icone, ICONE_DA_EMPRESA, Travado } from "./pecas";
import { recusaDaApi } from "../../../lib/recusa-da-api";

const NATUREZAS = naturezasDeCategoria.map((n) => ({ value: n, label: ROTULO_DA_NATUREZA[n], icone: ICONE_DA_NATUREZA[n] }));

/** Nova categoria e Editar categoria (Figma 08F e 08G). O código vem do grupo; código, tipo, empresa e grupo não mudam depois. */
export function CategoriaJanela({ categoria, categorias, grupos, empresa, aoFechar, aoSalvar }: {
  categoria?: CategoriaFinanceira | undefined; categorias: readonly CategoriaFinanceira[]; grupos: readonly GrupoDeCategoria[]; empresa: CompanyKey | null;
  aoFechar: () => void; aoSalvar: (salva: CategoriaEditada, aviso: string) => void;
}) {
  const id = useId();
  const [campos, setCampos] = useState<CamposDaCategoria>(() => camposDaCategoria(categoria, empresa));
  const [erros, setErros] = useState<ErrosDe<CamposDaCategoria>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (parcial: Partial<CamposDaCategoria>) => {
    setCampos((c) => ({ ...c, ...parcial }));
    setErros((e) => ({ ...e, ...Object.fromEntries(Object.keys(parcial).map((k) => [k, undefined])) }));
  };

  const tipo = categoria?.tipo ?? campos.tipo;
  const doMenu = grupos.filter((g) => g.empresa === campos.empresa && g.tipo === campos.tipo).map((g) => ({ value: g.id, label: `${g.codigo} · ${g.nome}`, icone: FolderOpen }));
  const marcada = campos.empresa ? categoriaDasTarifas(categorias, campos.empresa) : null;
  const outraMarcada = marcada && marcada.id !== categoria?.id ? marcada : null;

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const r = corpoDaCategoria(campos, categorias, grupos, categoria);
    if (!r.ok) { setErros(r.erros); return; }
    if (categoria && Object.keys(r.corpo).length === 0) { aoFechar(); return; }
    setEnviando(true); setFalha(null);
    const resposta = categoria
      ? await enviar<CategoriaEditada>(`/api/financeiro/categorias/${categoria.id}`, "PATCH", r.corpo)
      : await enviar<CategoriaEditada>("/api/financeiro/categorias", "POST", r.corpo);
    setEnviando(false);
    if (resposta.ok) {
      const d = resposta.dados;
      const troca = d.desmarcada ? ` ${d.desmarcada.codigo} · ${d.desmarcada.nome} deixou de ser a das tarifas bancárias.` : "";
      aoSalvar(d, `${d.codigo} · ${d.nome} ${categoria ? "atualizada" : "cadastrada"}.${troca}`);
      return;
    }
    const recusa = recusaDaApi(resposta.erro, ["empresa", "grupoId", "nome", ...(tipo === "despesa" ? ["tarifaBancaria"] : [])]);
    setErros(recusa.porCampo);
    setFalha(recusa.geral);
  }

  const chaveDasTarifas = tipo === "despesa"
    ? <Chave titulo="Tarifas bancárias" ligada={campos.tarifaBancaria} desabilitada={!campos.ativa} erro={erros.tarifaBancaria}
      nota={campos.tarifaBancaria && outraMarcada ? `Hoje é a ${outraMarcada.codigo} · ${outraMarcada.nome}, que deixa de ser` : "Usar ao criar tarifa na Conciliação"}
      aoMudar={(tarifaBancaria) => mudar({ tarifaBancaria })} />
    : null;

  return <ModalPadrao titulo={categoria ? "Editar categoria" : "Nova categoria"} subtitulo={categoria ? categoria.nome : "Entra no plano de contas da empresa"}
    icone={categoria ? Pencil : Tag} aoFechar={aoFechar} saidaAnimada={false} onSubmit={salvar} rodapeCheioNoMobile className={estilos.janela}
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}><Icone de={categoria ? Check : Plus} traco={1.4} />{enviando ? "Salvando…" : categoria ? "Salvar alterações" : "Cadastrar categoria"}</button>
    </>}>
    {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert">{falha}</div> : null}
    {categoria
      ? <Travado itens={[
        { rotulo: "Tipo", valor: <><span className={tipo === "despesa" ? estilos.saida : estilos.entrada}><Icone de={tipo === "despesa" ? ArrowUp : ArrowDown} /></span>{tipo === "despesa" ? "Despesa" : "Receita"}</> },
        { rotulo: "Empresa", valor: <><Icone de={ICONE_DA_EMPRESA[categoria.empresa]} />{ROTULO_DA_EMPRESA[categoria.empresa]}</> },
        { rotulo: "Código", valor: categoria.codigo },
      ]} />
      : <>
        <CartoesDeEscolha<CamposDaCategoria["tipo"]> rotulo="Tipo" visivel={false} valor={campos.tipo} opcoes={[
          { value: "despesa", nome: "Despesa", nota: "Sai do caixa", icone: ArrowUp, tom: estilos.cartaoDespesa },
          { value: "receita", nome: "Receita", nota: "Entra no caixa", icone: ArrowDown },
        ]} aoMudar={(novo) => mudar({
          tipo: novo, grupoId: "",
          natureza: novo === "receita" && campos.natureza === "outros" ? "receita" : novo === "despesa" && campos.natureza === "receita" ? "outros" : campos.natureza,
          ...(novo === "receita" ? { tarifaBancaria: false } : {}),
        })} />
        <div className={estilos.duas}>
          <CampoDeSelecao id={`${id}-empresa`} rotulo="Empresa" icone={Building2} opcoes={EMPRESAS.map((e) => ({ value: e, label: ROTULO_DA_EMPRESA[e], icone: Building2 }))}
            valor={campos.empresa} placeholder="Selecione a empresa" erro={erros.empresa} aoMudar={(v) => mudar({ empresa: v as CompanyKey, grupoId: "" })} />
          <CampoDeSelecao id={`${id}-grupo`} rotulo="Grupo" icone={FolderOpen} opcoes={doMenu} valor={campos.grupoId} erro={erros.grupoId} desabilitado={doMenu.length === 0}
            placeholder={!campos.empresa ? "Escolha a empresa" : doMenu.length === 0 ? "Crie em Grupos" : "Selecione o grupo"} aoMudar={(grupoId) => mudar({ grupoId })} />
        </div>
      </>}
    <CampoDeTexto id={`${id}-nome`} rotulo="Nome da categoria" icone={FileText} maxLength={120} autoComplete="off" value={campos.nome} erro={erros.nome} onChange={(e) => mudar({ nome: e.target.value })} />
    <div className={estilos.duas}>
      <div className={`${m.campo} ${estilos.campoTravado}`}>
        <label htmlFor={`${id}-travado`}>{categoria ? `Grupo ${categoria.grupo.codigo}` : "Código"}</label>
        <div className={`${m.caixa} ${estilos.caixaTravada}`}>
          <span className={m.caixaIcone} aria-hidden="true"><Icone de={categoria ? FolderOpen : Hash} tamanho={20} /></span>
          <input id={`${id}-travado`} className={m.entrada} readOnly value={categoria ? categoria.grupo.nome : codigoDaNova(campos, categorias, grupos)} />
          <Icone de={Lock} tamanho={18} />
        </div>
      </div>
      <CampoDeSelecao id={`${id}-natureza`} rotulo="Natureza" icone={ICONE_DA_NATUREZA[campos.natureza]} opcoes={NATUREZAS} valor={campos.natureza} aoMudar={(v) => mudar({ natureza: v as CamposDaCategoria["natureza"] })} />
    </div>
    {chaveDasTarifas}
    {categoria ? <Chave titulo="Categoria ativa" nota="Inativa, sai dos menus; os lançamentos continuam" ligada={campos.ativa}
      aoMudar={(ativa) => mudar({ ativa, ...(ativa ? {} : { tarifaBancaria: false }) })} /> : null}
  </ModalPadrao>;
}

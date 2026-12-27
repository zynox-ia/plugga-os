"use client";

import { categoriasDeItemDeEstoque, rotulosDaCategoriaDeItemDeEstoque, type CompanyKey, type ItemDeEstoque } from "@plugga/shared";
import { Banknote, Check, Flag, Hash, IdCard, Lock, Package, Pencil, Tag, Type } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { enviar, type ErroDoFormulario } from "../../../lib/clientes";
import { COR_DA_EMPRESA, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { numeroDigitado, paraContrato, qtd, UNIDADES_DE_ESTOQUE } from "../../../lib/estoque";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import { FecharModal } from "../../modal";
import estilos from "./janelas.module.css";

const NOME_DA_UNIDADE: Record<string, string> = { un: "Unidade", m: "Metro", par: "Par", kit: "Kit", cx: "Caixa", kg: "Quilo", rolo: "Rolo", lote: "Lote", l: "Litro" };
const rotuloDaUnidade = (u: string) => (NOME_DA_UNIDADE[u] ? `${NOME_DA_UNIDADE[u]} (${u})` : u);
const CATEGORIAS = categoriasDeItemDeEstoque.map((c) => ({ value: c, label: rotulosDaCategoriaDeItemDeEstoque[c] }));

/**
 * "Novo item" e "Editar item" (Figma 03E e 03F). No item novo, o saldo de hoje
 * entra como a primeira movimentação; depois o saldo só muda por movimentação.
 */
export function JanelaDoItem({ item, aoCancelar, aoSalvar, aoMovimentar }: {
  item?: ItemDeEstoque;
  aoCancelar: () => void;
  aoSalvar: (item: ItemDeEstoque) => void;
  aoMovimentar?: () => void;
}) {
  const [empresa, setEmpresa] = useState<CompanyKey | null>(item?.empresa ?? null);
  const [nome, setNome] = useState(item?.nome ?? "");
  const [categoria, setCategoria] = useState<string>(item?.categoria ?? "");
  const [unidade, setUnidade] = useState(item?.unidade ?? "un");
  const [codigo, setCodigo] = useState(item?.codigo ?? "");
  const [minimo, setMinimo] = useState(item ? Number(item.estoqueMinimo).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) : "");
  const [observacoes, setObservacoes] = useState(item?.observacoes ?? "");
  const [ativo, setAtivo] = useState(item?.ativo ?? true);
  const [saldo, setSaldo] = useState("");
  const [custo, setCusto] = useState("");
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const corpo = useRef<HTMLDivElement>(null);
  const focar = useRef(false);
  const unidades = Array.from(new Set([...UNIDADES_DE_ESTOQUE, unidade])).map((u) => ({ value: u, label: rotuloDaUnidade(u) }));
  const travada = Boolean(item && !item.podeTrocarEmpresa);
  const saldoN = saldo.trim() ? numeroDigitado(saldo) : null;
  const custoN = custo.trim() ? numeroDigitado(custo, 2) : null;

  useEffect(() => {
    if (!erro || !focar.current) return;
    focar.current = false;
    const alvo = corpo.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-erro="true"] input');
    alvo?.focus(); alvo?.scrollIntoView({ block: "center" });
  }, [erro]);
  const e = (campo: string) => erro?.porCampo[campo];

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const porCampo: Record<string, string> = {};
    if (!empresa) porCampo.empresa = "Escolha a empresa do item.";
    if (!nome.trim()) porCampo.nome = "Informe o nome do item.";
    if (!categoria) porCampo.categoria = "Escolha a categoria.";
    if (codigo.trim() && !/^[A-Za-z0-9./-]+$/.test(codigo.trim())) porCampo.codigo = "Use letras, números, ponto, hífen ou barra.";
    const min = minimo.trim() ? numeroDigitado(minimo) : 0;
    if (min === null) porCampo.estoqueMinimo = "Informe um número, como 20.";
    if (!item) {
      if (saldo.trim() && (saldoN === null || saldoN <= 0)) porCampo.saldoInicial = "Informe uma quantidade maior que zero.";
      if (custo.trim() && (custoN === null || custoN <= 0)) porCampo.custoUnitario = "Informe o custo, como 9,50.";
      if (saldoN && !custo.trim()) porCampo.custoUnitario = "Informe o custo do saldo de hoje.";
      if (custoN && !saldo.trim()) porCampo.saldoInicial = "Informe a quantidade.";
    }
    if (Object.keys(porCampo).length) { focar.current = true; setErro({ mensagem: "Confira os campos destacados.", porCampo }); return; }

    const base = { empresa, nome: nome.trim(), categoria, unidade, estoqueMinimo: paraContrato(min ?? 0, 3), ...(codigo.trim() ? { codigo: codigo.trim() } : {}) };
    setEnviando(true); setErro(null);
    let r = item
      ? await enviar<ItemDeEstoque>(`/api/suprimentos/estoque/itens/${item.id}`, "PATCH", { ...base, observacoes: observacoes.trim() || null, ...(travada ? { empresa: undefined } : {}) })
      : await enviar<ItemDeEstoque>("/api/suprimentos/estoque/itens", "POST", { ...base, ...(saldoN ? { saldoInicial: paraContrato(saldoN, 3), custoUnitario: custoN!.toFixed(2) } : {}) });
    // "Item ativo" usa a ação própria de inativar e reativar.
    if (r.ok && item && ativo !== item.ativo) r = await enviar<ItemDeEstoque>(`/api/suprimentos/estoque/itens/${item.id}/${ativo ? "reativar" : "inativar"}`, "POST", {});
    setEnviando(false);
    if (r.ok) { aoSalvar(r.dados); return; }
    focar.current = true; setErro(r.erro);
  }

  const total = saldoN && custoN ? Math.round(saldoN * custoN * 100) / 100 : null;

  return <ModalPadrao titulo={item ? "Editar item" : "Novo item"} subtitulo={item ? `${item.codigo} · ${item.nome}` : "Cadastre um material no estoque"} icone={item ? Pencil : Package} aoFechar={aoCancelar} onSubmit={salvar}
    rodape={<><FecharModal>{(f) => <button type="button" className={m.texto} onClick={f} disabled={enviando}>Cancelar</button>}</FecharModal>
      <button type="submit" className={m.primario} disabled={enviando}><Check size={16} {...ICONE} />{enviando ? "Salvando…" : item ? "Salvar alterações" : "Cadastrar item"}</button></>}>
    <div ref={corpo} style={{ display: "contents" }}>
      {erro?.mensagem && !Object.values(erro.porCampo).some(Boolean) ? <p role="alert" className={`${m.aviso} ${m.avisoErro}`}>{erro.mensagem}</p> : null}

      {item ? <div className={estilos.fixos}>
        {travada ? <div><Lock size={16} {...ICONE} /><p><span>Empresa</span><strong>{ROTULO_DA_EMPRESA[item.empresa]}</strong></p></div> : null}
        <div><Lock size={16} {...ICONE} /><p><span>Saldo</span><strong>{qtd(item.saldo.emEstoque, item.unidade)}</strong></p>{aoMovimentar && item.ativo ? <button type="button" onClick={aoMovimentar}>Movimentar</button> : null}</div>
      </div> : null}
      {travada ? null : <div data-erro={e("empresa") ? "true" : undefined}>
        <fieldset className={`${estilos.opcoes} ${estilos.empresas}`} aria-describedby={e("empresa") ? "item-empresa-erro" : undefined}>
          <legend className="sr-only">Empresa</legend>
          <div>{(["waze", "plugga"] as const).map((k) => <label key={k}>
            <input type="radio" name="item-empresa" value={k} checked={empresa === k} onChange={() => setEmpresa(k)} />
            <i style={{ background: COR_DA_EMPRESA[k] }} aria-hidden="true" /><span>{ROTULO_DA_EMPRESA[k]}</span>
          </label>)}</div>
        </fieldset>
        {e("empresa") ? <span id="item-empresa-erro" className={m.erro} role="alert">{e("empresa")}</span> : null}
      </div>}

      <CampoDeTexto id="item-nome" rotulo="Nome do item" icone={Type} maxLength={200} value={nome} onChange={(ev) => setNome(ev.target.value)} erro={e("nome")} />
      <div className={estilos.duas}>
        <CampoDeSelecao id="item-categoria" rotulo="Categoria" icone={Tag} opcoes={CATEGORIAS} valor={categoria} aoMudar={setCategoria} erro={e("categoria")} />
        <CampoDeSelecao id="item-unidade" rotulo="Unidade" icone={Hash} opcoes={unidades} valor={unidade} aoMudar={setUnidade} erro={e("unidade")} />
      </div>
      <div className={estilos.duas}>
        <CampoDeTexto id="item-codigo" rotulo="Código" icone={IdCard} maxLength={40} placeholder="Automático" value={codigo} onChange={(ev) => setCodigo(ev.target.value)} erro={e("codigo")} />
        <CampoDeTexto id="item-minimo" rotulo="Estoque mínimo" icone={Flag} inputMode="decimal" autoComplete="off" placeholder={`0 ${unidade}`} value={minimo} onChange={(ev) => setMinimo(ev.target.value)} erro={e("estoqueMinimo")} />
      </div>

      {item ? <>
        <CampoDeTexto id="item-observacao" rotulo="Observação" maxLength={2000} value={observacoes} onChange={(ev) => setObservacoes(ev.target.value)} erro={e("observacoes")} />
        <div className={estilos.ativo}>
          <label>Item ativo<input type="checkbox" role="switch" checked={ativo} disabled={item.ativo && !item.podeInativar} onChange={(ev) => setAtivo(ev.target.checked)} /></label>
          {item.ativo && !item.podeInativar ? <small>Tem material reservado</small> : null}
        </div>
      </> : <fieldset className={estilos.saldo}>
        <legend>Saldo de hoje<small>Opcional</small></legend>
        <div className={estilos.duas}>
          <CampoDeTexto id="item-saldo" rotulo="Quantidade" icone={Package} inputMode="decimal" autoComplete="off" placeholder={`0 ${unidade}`} value={saldo} onChange={(ev) => setSaldo(ev.target.value)} erro={e("saldoInicial")} />
          <CampoDeTexto id="item-custo" rotulo="Custo por unidade" icone={Banknote} inputMode="decimal" autoComplete="off" placeholder="R$ 0,00" value={custo} onChange={(ev) => setCusto(ev.target.value)} erro={e("custoUnitario")} />
        </div>
        {total === null ? null : <p className={estilos.total}>Valor em estoque<b>{dinheiro(total)}</b></p>}
      </fieldset>}
    </div>
  </ModalPadrao>;
}

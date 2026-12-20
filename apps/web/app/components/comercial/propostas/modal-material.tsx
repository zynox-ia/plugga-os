"use client";

import { rotulosDaCategoriaDeItemDeEstoque, type CategoriaDeItemDeEstoque } from "@plugga/shared";
import { Building2, Hash, Info, ListFilter, Package, PencilLine, Plus, Search, Tag, TypeOutline, X } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { formatarReais } from "../../../lib/propostas";
import type { MaterialAvulso } from "../../../lib/propostas-rascunho";
import { FecharModal, Modal } from "../../modal";
import { CampoDeNumero, CampoDeSelecao, CampoDeTexto } from "./campos";
import styles from "./modal-material.module.css";
import type { ItemDeEstoqueDaProposta } from "./tipos-do-assistente";

type Aba = "estoque" | "distribuidores" | "semcadastro";
const ABAS: readonly { id: Aba; rotulo: string; icone: typeof Package }[] = [
  { id: "estoque", rotulo: "Estoque", icone: Package },
  { id: "distribuidores", rotulo: "Distribuidores", icone: Building2 },
  { id: "semcadastro", rotulo: "Item sem cadastro", icone: PencilLine },
];
const UNIDADES = ["un.", "m", "m²", "kg", "cx", "conj."] as const;
const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true } as const;

/** O saldo e a quantidade com a vírgula do pt-BR e sem zeros à direita ("1.200", "2,5"). */
const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

/**
 * "Adicionar material" (Figma 07D, 324:303197 / 324:303736 / 324:304297): três abas. Estoque lista os itens do Estoque de Suprimentos com o saldo
 * e o custo médio; sem saldo (ou sem custo), o item entra "a cotar". Distribuidores só mostra o que houver de catálogo com preço. Item sem cadastro
 * entra sempre "a cotar" e segue para a etapa Cotação.
 */
export function ModalMaterial({ estoque, materiais, aoAdicionar, aoFechar }: {
  estoque: readonly ItemDeEstoqueDaProposta[];
  materiais: readonly MaterialAvulso[];
  aoAdicionar: (novos: MaterialAvulso[]) => void;
  aoFechar: () => void;
}) {
  const id = useId();
  const [aba, setAba] = useState<Aba>("estoque");
  const [busca, setBusca] = useState("");
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [quantidade, setQuantidade] = useState(1);
  const [descricao, setDescricao] = useState("");
  const [categoria, setCategoria] = useState<CategoriaDeItemDeEstoque>("material_eletrico");
  const [unidade, setUnidade] = useState<string>("un.");
  const [qtdAvulsa, setQtdAvulsa] = useState(1);
  const [tentou, setTentou] = useState(false);

  const jaNaProposta = useMemo(() => new Set(materiais.map((m) => m.id)), [materiais]);
  const termo = busca.trim().toLowerCase();
  const achados = estoque.filter((i) => !termo || `${i.nome} ${i.codigo}`.toLowerCase().includes(termo));
  const item = estoque.find((i) => i.id === escolhido) ?? null;
  const total = item?.custoCentavos != null && item.disponivel > 0 ? Math.round(quantidade * item.custoCentavos) : null;

  function adicionarDoEstoque() {
    if (!item) return;
    const comSaldo = item.disponivel > 0 && item.custoCentavos !== null;
    aoAdicionar([{
      id: `estoque-${item.id}`, descricao: item.nome, detalhe: item.codigo, origem: comSaldo ? "estoque" : "acotar", selo: comSaldo ? `Estoque · ${num(item.disponivel)} ${item.unidade}` : "A cotar",
      unidade: item.unidade, quantidade, unitario: comSaldo ? item.custoCentavos : null,
    }]);
  }
  function adicionarSemCadastro() {
    setTentou(true);
    if (!descricao.trim() || !(qtdAvulsa > 0)) return;
    aoAdicionar([{ id: `avulso-${Date.now().toString(36)}`, descricao: descricao.trim(), detalhe: "Item sem cadastro", origem: "acotar", selo: "A cotar", unidade: unidade === "un." ? "" : unidade, quantidade: qtdAvulsa, unitario: null }]);
  }

  return <Modal rotulo="Adicionar material" aoFechar={aoFechar} saidaAnimada={false} className={styles.dialogo}>
    <div className={styles.corpo}>
      <header className={styles.cabecalho}>
        <span className={styles.icone} aria-hidden="true"><Package size={22} {...ICONE} /></span>
        <div className={styles.titulos}><h2>Adicionar material</h2><p>Busque no estoque, nos distribuidores ou cadastre um item.</p></div>
        <FecharModal>{() => <button type="button" className={styles.fechar} aria-label="Fechar" onClick={aoFechar}><X size={18} {...ICONE} aria-hidden="true" /></button>}</FecharModal>
      </header>
      <div className={styles.conteudo}>
        <div className={styles.abas} role="tablist" aria-label="Origem do material">
          {ABAS.map((a) => <button key={a.id} type="button" role="tab" id={`${id}-${a.id}`} aria-selected={aba === a.id} aria-controls={`${id}-painel`} className={styles.aba} onClick={() => setAba(a.id)}><a.icone size={16} {...ICONE} aria-hidden="true" />{a.rotulo}</button>)}
        </div>
        <div id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${aba}`} className={styles.painel}>
          {aba === "estoque" ? <>
            <CampoDeTexto rotulo="Buscar no estoque" icone={<Search size={20} {...ICONE} />} value={busca} onChange={(e) => setBusca(e.target.value)} autoComplete="off" />
            <p className={styles.contagem} role="status">{estoque.length === 0 ? "Nenhum item cadastrado no estoque." : `${achados.length} ${achados.length === 1 ? "resultado" : "resultados"} no estoque`}</p>
            <ul className={styles.lista}>
              {achados.map((i) => {
                const ja = jaNaProposta.has(`estoque-${i.id}`);
                const semSaldo = !(i.disponivel > 0) || i.custoCentavos === null;
                const marcado = escolhido === i.id;
                return <li key={i.id}>
                  <label className={styles.opcao} data-marcada={marcado || undefined} data-desabilitada={ja || undefined}>
                    <input type="radio" name={`${id}-item`} className="sr-only" disabled={ja} checked={marcado} onChange={() => { setEscolhido(i.id); setQuantidade(1); }} />
                    <span className={styles.radio} aria-hidden="true" />
                    <span className={styles.opcaoTexto}>
                      <strong>{i.nome}</strong>
                      <span className={styles.meta}>
                        <span className={styles.selo} data-tom={ja ? "ja" : semSaldo ? "sem" : "em"}>{ja ? "Já na proposta" : semSaldo ? "Sem saldo" : "Em estoque"}</span>
                        <small>{i.codigo} · {semSaldo ? "entra como a cotar" : `Saldo ${num(i.disponivel)} ${i.unidade}`}</small>
                      </span>
                    </span>
                    <span className={styles.preco}>
                      {i.custoCentavos !== null ? <strong>{formatarReais(i.custoCentavos)} / {i.unidade}</strong> : <strong>Sem preço</strong>}
                      {marcado ? <span className={styles.passo}>
                        <button type="button" aria-label="Menos" onClick={() => setQuantidade((q) => Math.max(1, q - 1))}>−</button>
                        <span>{num(quantidade)} {i.unidade}</span>
                        <button type="button" aria-label="Mais" onClick={() => setQuantidade((q) => q + 1)}>+</button>
                      </span> : null}
                    </span>
                  </label>
                </li>;
              })}
            </ul>
          </> : null}
          {aba === "distribuidores" ? <div className={styles.vazio}>
            <span aria-hidden="true"><Building2 size={22} {...ICONE} /></span>
            <strong>Nenhum catálogo de distribuidor</strong>
            <p>Não há distribuidores com preços cadastrados. Use o estoque ou cadastre um item sem cadastro.</p>
          </div> : null}
          {aba === "semcadastro" ? <>
            <CampoDeTexto rotulo="Descrição *" icone={<Tag size={20} {...ICONE} />} value={descricao} maxLength={120} onChange={(e) => setDescricao(e.target.value)} erro={tentou && !descricao.trim() ? "Informe a descrição." : undefined} />
            <div className={styles.tres}>
              <CampoDeSelecao rotulo="Categoria" icone={<ListFilter size={20} {...ICONE} />} valor={categoria} opcoes={(Object.keys(rotulosDaCategoriaDeItemDeEstoque) as CategoriaDeItemDeEstoque[]).map((c) => ({ value: c, label: rotulosDaCategoriaDeItemDeEstoque[c] }))} aoMudar={(c) => setCategoria(c as CategoriaDeItemDeEstoque)} />
              <CampoDeSelecao rotulo="Unidade" icone={<TypeOutline size={20} {...ICONE} />} valor={unidade} opcoes={UNIDADES.map((u) => ({ value: u, label: u }))} aoMudar={setUnidade} />
              <CampoDeNumero rotulo="Quantidade *" icone={<Hash size={20} {...ICONE} />} valor={qtdAvulsa} casas={2} aparar max={1_000_000} erro={tentou && !(qtdAvulsa > 0) ? "Informe a quantidade." : undefined} aoMudar={setQtdAvulsa} />
            </div>
            <p className={styles.aviso}><Info size={18} {...ICONE} aria-hidden="true" />Sem preço cadastrado, o item entra como A cotar e segue para a etapa Cotação.</p>
          </> : null}
        </div>
      </div>
      <footer className={styles.rodape}>
        <button type="button" className={styles.cancelar} onClick={aoFechar}>Cancelar</button>
        {aba === "estoque" && item ? <span className={styles.somaDoRodape}>1 item{total !== null ? ` · ${formatarReais(total)}` : " · a cotar"}</span> : null}
        {aba === "semcadastro"
          ? <button type="button" className={styles.adicionar} onClick={adicionarSemCadastro}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar como a cotar</button>
          : <button type="button" className={styles.adicionar} disabled={!item} onClick={adicionarDoEstoque}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar à proposta</button>}
      </footer>
    </div>
  </Modal>;
}


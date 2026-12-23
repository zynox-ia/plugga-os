"use client";

import { proximoCodigoDeGrupo, type CategoriaFinanceira, type CompanyKey, type GrupoDeCategoria, type TipoDeCategoria } from "@plugga/shared";
import { ArrowDown, ArrowUp, Check, FolderOpen, GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import estilos from "./configuracoes.module.css";
import { EMPRESAS, Icone, SeletorDeEmpresa } from "./pecas";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

const TIPOS: readonly TipoDeCategoria[] = ["despesa", "receita"];

type Item = { chave: string; id?: string; codigo: string; nome: string; categorias: number };
type Rascunho = { itens: Item[]; excluir: string[] };
type Chave = `${CompanyKey}|${TipoDeCategoria}`;

/**
 * Grupos de categorias (Figma 08J): por empresa, em Despesas e Receitas. Renomear, arrastar (ou setas no puxador), criar e
 * excluir o vazio ficam em rascunho até "Salvar alterações". Arrastar muda só a ordem na tela, nunca os códigos.
 */
export function GruposJanela({ grupos, categorias, empresaInicial, aoFechar, aoSalvar }: {
  grupos: readonly GrupoDeCategoria[]; categorias: readonly CategoriaFinanceira[]; empresaInicial: CompanyKey;
  aoFechar: () => void; aoSalvar: (aviso: string) => void;
}) {
  const [empresa, setEmpresa] = useState<CompanyKey>(empresaInicial);
  const [tipo, setTipo] = useState<TipoDeCategoria>("despesa");
  const [rascunhos, setRascunhos] = useState<Partial<Record<Chave, Rascunho>>>({});
  const [editando, setEditando] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const lista = useRef<HTMLUListElement>(null);
  const novos = useRef(0);
  const focar = useRef<string | null>(null);

  const quantas = (g: GrupoDeCategoria) => categorias.filter((c) => c.empresa === g.empresa && c.tipo === g.tipo && c.grupo.codigo === g.codigo && c.grupo.nome === g.nome).length;
  const original = (e: CompanyKey, t: TipoDeCategoria): Rascunho => ({
    itens: grupos.filter((g) => g.empresa === e && g.tipo === t).sort((a, b) => a.ordem - b.ordem || a.codigo.localeCompare(b.codigo))
      .map((g) => ({ chave: g.id, id: g.id, codigo: g.codigo, nome: g.nome, categorias: quantas(g) })),
    excluir: [],
  });
  const de = (e: CompanyKey, t: TipoDeCategoria) => rascunhos[`${e}|${t}`] ?? original(e, t);
  const atual = de(empresa, tipo);
  const mudar = (proximo: Rascunho) => { setRascunhos((r) => ({ ...r, [`${empresa}|${tipo}`]: proximo })); setFalha(null); };
  const renomear = (chave: string, nome: string) => mudar({ ...atual, itens: atual.itens.map((i) => (i.chave === chave ? { ...i, nome } : i)) });

  // O campo do grupo novo (ou o que o lápis abriu, no celular) recebe o foco quando aparece.
  useEffect(() => {
    if (!focar.current) return;
    lista.current?.querySelector<HTMLInputElement>(`[data-nome="${focar.current}"]`)?.focus();
    focar.current = null;
  });

  function mover(chave: string, para: number) {
    const i = atual.itens.findIndex((x) => x.chave === chave);
    if (i < 0 || para < 0 || para >= atual.itens.length || para === i) return;
    const itens = [...atual.itens];
    const [item] = itens.splice(i, 1);
    itens.splice(para, 0, item!);
    mudar({ ...atual, itens });
    setAnuncio(`${item!.nome || "Grupo novo"}: posição ${para + 1} de ${itens.length}.`);
  }

  function teclas(evento: KeyboardEvent, chave: string, i: number) {
    const para = evento.key === "ArrowUp" ? i - 1 : evento.key === "ArrowDown" ? i + 1 : evento.key === "Home" ? 0 : evento.key === "End" ? atual.itens.length - 1 : null;
    if (para === null) return;
    evento.preventDefault();
    focar.current = null;
    mover(chave, para);
    const puxador = evento.currentTarget as HTMLElement;
    requestAnimationFrame(() => puxador.focus());
  }

  /** Arrastar por ponteiro (mouse e toque): a linha vai para onde o ponteiro está. */
  function arrastar(evento: PointerEvent) {
    if (!arrastando) return;
    const linhas = [...(lista.current?.children ?? [])];
    const para = linhas.findIndex((l) => evento.clientY < l.getBoundingClientRect().bottom);
    mover(arrastando, para < 0 ? linhas.length - 1 : para);
  }

  function novoGrupo() {
    const usados = [
      ...grupos.filter((g) => g.empresa === empresa),
      ...TIPOS.flatMap((t) => de(empresa, t).itens.filter((i) => !i.id).map((i) => ({ tipo: t, codigo: i.codigo }))),
    ];
    const codigo = proximoCodigoDeGrupo(usados, tipo);
    if (!codigo) { setFalha("Não há código de grupo livre neste nível."); return; }
    const chave = `novo-${++novos.current}`;
    focar.current = chave;
    setEditando(chave);
    mudar({ ...atual, itens: [...atual.itens, { chave, codigo, nome: "", categorias: 0 }] });
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const mudados = EMPRESAS.flatMap((e) => TIPOS.map((t) => ({ e, t, r: rascunhos[`${e}|${t}`] })))
      .filter((x): x is { e: CompanyKey; t: TipoDeCategoria; r: Rascunho } => !!x.r && JSON.stringify(x.r) !== JSON.stringify(original(x.e, x.t)));
    const curto = mudados.find((x) => x.r.itens.some((i) => i.nome.trim().length < 2));
    if (curto) { setEmpresa(curto.e); setTipo(curto.t); setFalha("Todo grupo precisa de um nome com ao menos 2 letras."); return; }
    if (mudados.length === 0) { aoFechar(); return; }
    setEnviando(true); setFalha(null);
    let gravados = 0;
    for (const { e, t, r } of mudados) {
      const resposta = await enviar<GrupoDeCategoria[]>("/api/financeiro/grupos", "PUT", {
        empresa: e, tipo: t, excluir: r.excluir, grupos: r.itens.map((i) => ({ ...(i.id ? { id: i.id } : {}), nome: i.nome.trim() })),
      });
      if (!resposta.ok) {
        setEnviando(false);
        setFalha(fraseDaRecusa(resposta.erro));
        if (gravados > 0) aoSalvar("Parte dos grupos foi salva.");
        return;
      }
      gravados += 1;
    }
    aoSalvar("Grupos salvos.");
    aoFechar();
  }

  const doisTipos = TIPOS.map((t) => de(empresa, t).itens.length);
  const total = categorias.filter((c) => c.empresa === empresa).length;
  const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

  return <ModalPadrao titulo="Grupos de categorias" subtitulo={`${plural(doisTipos[0]! + doisTipos[1]!, "grupo", "grupos")} · ${plural(total, "categoria", "categorias")}`}
    icone={FolderOpen} aoFechar={aoFechar} saidaAnimada={false} onSubmit={salvar} rodapeCheioNoMobile className={estilos.janela}
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}><Icone de={Check} traco={1.4} />{enviando ? "Salvando…" : "Salvar alterações"}</button>
    </>}>
    {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert">{falha}</div> : null}
    <div className={estilos.barra}>
      <div className={estilos.abas} role="tablist" aria-label="Tipo do grupo">
        {TIPOS.map((t, i) => <button key={t} type="button" role="tab" aria-selected={tipo === t} onClick={() => { setTipo(t); setEditando(null); }}>
          <Icone de={t === "despesa" ? ArrowUp : ArrowDown} tamanho={15} />{t === "despesa" ? "Despesas" : "Receitas"} {doisTipos[i]}
        </button>)}
      </div>
      <SeletorDeEmpresa valor={empresa} aoMudar={(e) => { setEmpresa(e); setEditando(null); }} />
    </div>
    {atual.itens.length > 0 ? <ul ref={lista} className={estilos.grupos} aria-label={tipo === "despesa" ? "Grupos de despesas" : "Grupos de receitas"}>
      {atual.itens.map((g, i) => {
        const nome = g.nome.trim() || "grupo novo";
        return <li key={g.chave} data-arrastando={arrastando === g.chave || undefined} data-editando={editando === g.chave || undefined}>
          <button type="button" className={estilos.puxador} aria-label={`Mover ${nome}: use as setas`} title="Arraste ou use as setas"
            onKeyDown={(e) => teclas(e, g.chave, i)} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setArrastando(g.chave); }}
            onPointerMove={arrastar} onPointerUp={() => setArrastando(null)} onPointerCancel={() => setArrastando(null)}>
            <Icone de={GripVertical} />
          </button>
          <span className={estilos.codigoDoGrupo}>{g.codigo}</span>
          <input className={estilos.nomeDoGrupo} data-nome={g.chave} aria-label={`Nome do grupo ${g.codigo}`} maxLength={80} autoComplete="off" value={g.nome} onChange={(e) => renomear(g.chave, e.target.value)}
            onBlur={() => setEditando((x) => (x === g.chave && g.nome.trim() ? null : x))} />
          <span className={estilos.textoDoGrupo} aria-hidden="true"><strong>{g.nome}</strong><small>{g.codigo} · {g.categorias === 0 ? "vazio" : plural(g.categorias, "categoria", "categorias")}</small></span>
          <span className={estilos.contagem}>{g.categorias === 0 ? "Vazio" : plural(g.categorias, "categoria", "categorias")}</span>
          <button type="button" className={`${estilos.acao} ${estilos.lapisDoGrupo}`} aria-label={`Renomear ${nome}`} onClick={() => { focar.current = g.chave; setEditando(g.chave); }}><Icone de={Pencil} /></button>
          {g.categorias === 0
            ? <button type="button" className={`${estilos.acao} ${estilos.excluir}`} aria-label={`Excluir ${nome}`} title="Excluir"
              onClick={() => mudar({ itens: atual.itens.filter((x) => x.chave !== g.chave), excluir: g.id ? [...atual.excluir, g.id] : atual.excluir })}><Icone de={Trash2} /></button>
            : <span className={estilos.semAcao} />}
        </li>;
      })}
    </ul> : null}
    <button type="button" className={`${m.secundario} ${estilos.novoGrupo}`} onClick={novoGrupo}><Icone de={Plus} traco={1.4} />Novo grupo</button>
    <span className="sr-only" role="status">{anuncio}</span>
  </ModalPadrao>;
}

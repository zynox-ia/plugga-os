"use client";

import { Archive, ArrowLeft, CircleAlert, CircleCheck, Ellipsis, Eye, Mail, Pencil, Search, Send, ShieldCheck, Trash2, UserPlus, UserRoundCheck, Users, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { papelDoAcesso, type ListaDaEquipe, type MembroDaEquipe } from "@plugga/shared";

import { MenuDeAcoes, type ItemDoMenu } from "../components/clientes/base/menu-de-acoes";
import { areasDoAcesso, contarPapel, filtrarEquipe, haQuanto, PAPEIS, pessoas, quando, resumoDaEquipe, validadeDoConvite, type FiltroDaEquipe } from "../lib/equipe";
import { ROTULO_DO_PAPEL } from "../lib/organizacao";
import { AcessoDaPessoa } from "./equipe-acesso";
import { ConvidarPessoa, EditarPessoa, FichaDaPessoa, PopupDePerigo } from "./equipe-modais";
import { FotoDaPessoa, pedirEquipe, SeloDaPessoa, textoDoErro, traco, useCelular, type Rascunho } from "./equipe-partes";
import estilos from "./equipe.module.css";
import { Notificacao, type DadosDaNotificacao } from "./notificacao";
import { Aviso, Cartao, IconeDoBotao } from "./pecas";
import pecas from "./pecas.module.css";

type Janela =
  | { tipo: "convidar" }
  | { tipo: "ficha"; id: string }
  | { tipo: "editar"; id: string }
  | { tipo: "remover"; id: string };

const FILTROS: readonly { valor: FiltroDaEquipe; rotulo: string; icone: LucideIcon }[] = [
  { valor: "todos", rotulo: "Todos", icone: Users },
  { valor: "ativos", rotulo: "Ativos", icone: CircleCheck },
  { valor: "convites", rotulo: "Convites", icone: Mail },
  { valor: "inativos", rotulo: "Inativos", icone: Archive },
];
const VAZIO: Record<FiltroDaEquipe, string> = {
  todos: "Ninguém na equipe ainda.",
  ativos: "Nenhuma pessoa ativa.",
  convites: "Nenhum convite pendente.",
  inativos: "Nenhuma pessoa inativa.",
};
/** A busca só aparece quando a lista deixa de caber num olhar. */
const PESSOAS_PARA_BUSCAR = 9;

/**
 * Configurações → Equipe (Figma 04A e 04B). O que cada pessoa pode aqui vem do servidor (`escopo`, `podeEditar`…):
 * a tela não recalcula a escada, para não mostrar um botão que a API recusa.
 */
export function EquipeView({ inicial, aoCarregar }: { inicial: ListaDaEquipe | null; aoCarregar?: (lista: ListaDaEquipe) => void }) {
  const [dados, setDados] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroDaEquipe>("todos");
  const [busca, setBusca] = useState("");
  const [janela, setJanela] = useState<Janela | null>(null);
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [notificacao, setNotificacao] = useState<DadosDaNotificacao | null>(null);
  const celular = useCelular();
  const fecharNotificacao = useCallback(() => setNotificacao(null), []);

  const carregar = useCallback(async () => {
    try {
      const lista = await pedirEquipe<ListaDaEquipe>("", "GET");
      setDados(lista);
      setErro(null);
      aoCarregar?.(lista);
    } catch (falha) {
      setErro(textoDoErro(falha));
    }
  }, [aoCarregar]);

  // A página já entrega a lista; só busca aqui quando ela não veio.
  useEffect(() => { if (inicial === null) void carregar(); }, [carregar, inicial]);

  // Trocar de página dentro da aba volta para o começo dela.
  const topo = useRef<HTMLDivElement>(null);
  const editandoAcesso = rascunho !== null;
  const paginaDeAntes = useRef(editandoAcesso);
  useEffect(() => {
    if (paginaDeAntes.current === editandoAcesso) return;
    paginaDeAntes.current = editandoAcesso;
    topo.current?.scrollIntoView({ block: "start" });
  }, [editandoAcesso]);

  if (!dados) {
    return erro
      ? <div className={estilos.pagina}><Aviso tom="erro" titulo="A equipe não carregou">{erro}</Aviso><button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={() => void carregar()}>Tentar de novo</button></div>
      : <p className={pecas.estado}>Carregando equipe…</p>;
  }

  const { membros, escopo } = dados;
  const membro = janela && "id" in janela ? membros.find((item) => item.id === janela.id) : undefined;
  const fechar = () => setJanela(null);
  const avisar = async (aviso: DadosDaNotificacao) => { setNotificacao(aviso); await carregar(); };

  async function reenviar(alvo: MembroDaEquipe) {
    setOcupado(alvo.id);
    try {
      await pedirEquipe(`/${alvo.id}/reenviar-convite`, "POST");
      await avisar(alvo.status === "invited"
        ? { titulo: "Convite enviado", texto: `${alvo.email} recebe o link por e-mail.` }
        : { titulo: "Link enviado", texto: `${alvo.email} recebe um link para criar outra senha.` });
    } catch (falha) {
      await avisar({ tom: "erro", titulo: "O e-mail não saiu", texto: textoDoErro(falha) });
    } finally {
      setOcupado(null);
    }
  }

  async function cancelarConvite(alvo: MembroDaEquipe) {
    setOcupado(alvo.id);
    try {
      await pedirEquipe(`/${alvo.id}/cancelar-convite`, "POST");
      setCancelando(null);
      await avisar({ titulo: "Convite cancelado", texto: `O link de ${alvo.email} não funciona mais.` });
    } catch (falha) {
      setCancelando(null);
      await avisar({ tom: "erro", titulo: "O convite não foi cancelado", texto: textoDoErro(falha) });
    } finally {
      setOcupado(null);
    }
  }

  if (rascunho) {
    return (
      <div ref={topo} className={estilos.pagina}>
        <AcessoDaPessoa rascunho={rascunho} aoMudar={setRascunho}
          aoVoltar={() => { setRascunho(null); setJanela({ tipo: rascunho.membro.status === "invited" ? "editar" : "ficha", id: rascunho.membro.id }); }}
          aoConcluir={(aviso) => { setRascunho(null); void avisar(aviso); }} />
      </div>
    );
  }

  const abrirAcesso = (alvo: MembroDaEquipe, extra: Partial<Rascunho> = {}) => {
    setJanela(null);
    setRascunho({ membro: alvo, nome: alvo.name, acesso: alvo.acesso, reativar: false, ...extra });
  };

  const itensDe = (alvo: MembroDaEquipe): ItemDoMenu[] => alvo.status === "invited" ? [
    { rotulo: "Reenviar convite", icone: Mail, aoEscolher: () => void reenviar(alvo), desabilitado: !alvo.podeReenviarConvite },
    { rotulo: "Editar papel e áreas", icone: Pencil, aoEscolher: () => setJanela({ tipo: "editar", id: alvo.id }), desabilitado: !alvo.podeEditar },
    { rotulo: "Cancelar convite", icone: X, perigo: true, divisorAntes: true, aoEscolher: () => setCancelando(alvo.id), desabilitado: !alvo.podeCancelarConvite },
  ] : [
    { rotulo: "Ver detalhes", icone: Eye, aoEscolher: () => setJanela({ tipo: "ficha", id: alvo.id }) },
    ...(alvo.podeEditar && alvo.status === "active" ? [{ rotulo: "Editar membro", icone: Pencil, aoEscolher: () => setJanela({ tipo: "editar", id: alvo.id }) }] : []),
    ...(alvo.podeReenviarConvite ? [{ rotulo: "Enviar link de nova senha", icone: Send, aoEscolher: () => void reenviar(alvo) }] : []),
    ...(alvo.podeReativar ? [{ rotulo: "Reativar membro", icone: UserRoundCheck, aoEscolher: () => setJanela({ tipo: "ficha", id: alvo.id }) }] : []),
    ...(alvo.podeRemover ? [{ rotulo: "Remover da equipe", icone: Trash2, perigo: true, divisorAntes: true, aoEscolher: () => setJanela({ tipo: "remover", id: alvo.id }) }] : []),
  ];

  const visiveis = filtrarEquipe(membros, filtro, busca);
  return (
    <div ref={topo} className={estilos.pagina}>
      <Cartao icone={Users} titulo="Equipe" descricao={resumoDaEquipe(membros)} className={estilos.equipe} lado={(
        <div className={estilos.controles}>
          <div className={estilos.filtros} role="radiogroup" aria-label="Mostrar">
            {FILTROS.map(({ valor, rotulo, icone: Icone }) => (
              <label key={valor}>
                <input type="radio" name="filtro-da-equipe" checked={filtro === valor} onChange={() => { setFiltro(valor); setCancelando(null); }} />
                <Icone {...traco} size={15} /><span>{rotulo}</span>
              </label>
            ))}
          </div>
          {escopo.podeConvidar ? <button type="button" className={`${pecas.botao} ${pecas.primario}`} onClick={() => setJanela({ tipo: "convidar" })}><IconeDoBotao icone={UserPlus} />Convidar pessoa</button> : null}
        </div>
      )}>
        {membros.length >= PESSOAS_PARA_BUSCAR ? (
          <label className={estilos.busca}><Search {...traco} size={16} /><input type="search" value={busca} onChange={(evento) => setBusca(evento.target.value)} placeholder="Buscar por nome ou e-mail" aria-label="Buscar na equipe" /></label>
        ) : null}
        <div className={estilos.tabela} role="table" aria-label="Pessoas da equipe">
          <div className={estilos.titulos} role="row">
            {["Pessoa", "Papel", "Áreas", "Status", "Último acesso"].map((titulo) => <span key={titulo} role="columnheader">{titulo}</span>)}
            <span role="columnheader"><span className={pecas.soLeitor}>Ações</span></span>
          </div>
          {visiveis.length === 0 ? <p className={estilos.vazio}>{busca.trim() ? "Ninguém com esse nome ou e-mail." : VAZIO[filtro]}</p> : null}
          {visiveis.map((alvo) => (
            <Linha key={alvo.id} membro={alvo} itens={itensDe(alvo)} ocupado={ocupado === alvo.id}
              faixa={celular ? null : cancelando === alvo.id ? "cancelar" : filtro === "convites" && (alvo.podeReenviarConvite || alvo.podeCancelarConvite) ? "convite" : null}
              aoAbrir={() => setJanela({ tipo: alvo.status === "invited" && alvo.podeEditar ? "editar" : "ficha", id: alvo.id })}
              aoReenviar={() => void reenviar(alvo)} aoPedirCancelamento={() => setCancelando(alvo.id)} aoManter={() => setCancelando(null)} aoCancelar={() => void cancelarConvite(alvo)} />
          ))}
        </div>
      </Cartao>

      {filtro === "todos" ? (
        <Cartao icone={ShieldCheck} titulo="Papéis" descricao="O que cada papel pode fazer nas áreas liberadas">
          <ul className={estilos.papeis}>
            {PAPEIS.map(({ papel, descricao }) => (
              <li key={papel}><strong>{ROTULO_DO_PAPEL[papel]}</strong><p>{descricao}</p><span className={estilos.etiqueta}>{pessoas(contarPapel(membros, papel))}</span></li>
            ))}
          </ul>
        </Cartao>
      ) : null}

      {janela?.tipo === "convidar" ? (
        <ConvidarPessoa escopo={escopo} aoFechar={fechar} aoConvidar={(email) => { fechar(); setFiltro("convites"); setBusca(""); void avisar({ titulo: "Convite enviado", texto: `${email} recebe o link por e-mail.` }); }}
          aoFalharNoEnvio={(texto) => { fechar(); setFiltro("convites"); void avisar({ tom: "erro", titulo: "O e-mail não saiu", texto }); }} />
      ) : null}
      {janela?.tipo === "ficha" && membro ? (
        <FichaDaPessoa membro={membro} aoFechar={fechar} aoEditar={() => setJanela({ tipo: "editar", id: membro.id })} aoAjustarAcesso={(reativar) => abrirAcesso(membro, { reativar })}
          aoConcluir={(aviso) => { fechar(); void avisar(aviso); }} aoAtualizar={(aviso) => void avisar(aviso)} />
      ) : null}
      {janela?.tipo === "editar" && membro ? (
        <EditarPessoa membro={membro} escopo={escopo} aoFechar={fechar} aoAjustarAcesso={(nome, acesso) => abrirAcesso(membro, { nome, acesso })} aoConcluir={(aviso) => { fechar(); void avisar(aviso); }} />
      ) : null}
      {janela?.tipo === "remover" && membro ? (
        <PopupDePerigo titulo={`Remover ${membro.name}?`} texto="A pessoa sai da lista e perde o acesso na hora. O histórico continua salvo. Para voltar, precisa de um convite novo." voltar="Manter na equipe" acao="Remover da equipe" icone={Trash2} aoVoltar={fechar}
          aoConfirmar={async () => { await pedirEquipe(`/${membro.id}/remover`, "POST"); fechar(); void avisar({ titulo: "Pessoa removida", texto: `${membro.name} não tem mais acesso.` }); }} />
      ) : null}
      {celular && cancelando ? (() => {
        const alvo = membros.find((item) => item.id === cancelando);
        return alvo ? <PopupDePerigo titulo="Cancelar convite?" texto={`O link enviado para ${alvo.email} deixa de funcionar. Você pode convidar de novo depois.`} voltar="Manter convite" acao="Cancelar convite" icone={X} aoVoltar={() => setCancelando(null)} aoConfirmar={() => cancelarConvite(alvo)} /> : null;
      })() : null}
      <Notificacao dados={notificacao} aoFechar={fecharNotificacao} />
    </div>
  );
}

function Linha({ membro, itens, faixa, ocupado, aoAbrir, aoReenviar, aoPedirCancelamento, aoManter, aoCancelar }: {
  membro: MembroDaEquipe;
  itens: ItemDoMenu[];
  faixa: "convite" | "cancelar" | null;
  ocupado: boolean;
  aoAbrir: () => void;
  aoReenviar: () => void;
  aoPedirCancelamento: () => void;
  aoManter: () => void;
  aoCancelar: () => void;
}) {
  const convite = membro.status === "invited";
  const papel = ROTULO_DO_PAPEL[papelDoAcesso(membro.acesso)];
  const areas = areasDoAcesso(membro.acesso);
  return (
    <div className={estilos.membro} role="rowgroup">
      <div className={estilos.linha} role="row" data-convite={convite || undefined}>
        <div className={estilos.pessoa} role="cell">
          <FotoDaPessoa membro={membro} tamanho="linha" />
          <div className={estilos.nome}>
            {/* O nome abre a pessoa; a área de clique cobre a linha inteira. */}
            <button type="button" className={estilos.abrir} aria-label={`${convite ? "Editar convite de" : "Ver detalhes de"} ${convite ? membro.email : membro.name}`} onClick={aoAbrir}>{convite ? membro.email : membro.name}</button>
            <span suppressHydrationWarning>{convite ? membro.convite ? `Convite enviado ${haQuanto(membro.convite.enviadoEm)}` : "Convite sem link válido" : membro.tipo === "agente_ia" ? "Agente de IA" : membro.email}</span>
          </div>
        </div>
        <span className={estilos.papel} role="cell">{papel}</span>
        <span className={estilos.areas} role="cell" data-papel={papel}>{areas}</span>
        <span className={estilos.situacao} role="cell"><SeloDaPessoa status={membro.status} /></span>
        <span className={estilos.acesso} role="cell" suppressHydrationWarning>{membro.ultimoAcessoEm ? quando(membro.ultimoAcessoEm) : "—"}</span>
        <span className={estilos.acoes} role="cell">
          <MenuDeAcoes rotulo={`Ações de ${membro.name}`} itens={itens} gatilho={<button type="button" className={estilos.mais} aria-label={`Mais ações de ${convite ? membro.email : membro.name}`} disabled={ocupado}><Ellipsis {...traco} size={14} /></button>} />
        </span>
      </div>
      {faixa === "convite" ? (
        <div className={estilos.faixa}>
          <span suppressHydrationWarning>{validadeDoConvite(membro.convite)}</span>
          <div>
            {membro.podeReenviarConvite ? <button type="button" className={estilos.texto} disabled={ocupado} onClick={aoReenviar}><Mail {...traco} size={20} />Reenviar convite</button> : null}
            {membro.podeCancelarConvite ? <button type="button" className={estilos.texto} disabled={ocupado} onClick={aoPedirCancelamento}><X {...traco} size={20} />Cancelar convite</button> : null}
          </div>
        </div>
      ) : faixa === "cancelar" ? (
        <div className={estilos.faixa} data-tom="erro" role="alert">
          <CircleAlert {...traco} size={18} />
          <span><strong>Cancelar o convite de {membro.email}?</strong>O link enviado deixa de funcionar. Você pode convidar de novo depois.</span>
          <div>
            <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoManter}><IconeDoBotao icone={ArrowLeft} />Manter convite</button>
            <button type="button" className={`${pecas.botao} ${pecas.perigo}`} disabled={ocupado} onClick={aoCancelar}><IconeDoBotao icone={X} ocupado={ocupado} />Cancelar convite</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

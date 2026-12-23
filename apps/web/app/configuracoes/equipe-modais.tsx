"use client";

import { ArrowLeft, CircleAlert, KeyRound, LayoutDashboard, LogOut, Mail, MessageSquareText, Pencil, Save, ShieldCheck, SlidersHorizontal, Trash2, User, UserPlus, X, type LucideIcon } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { conviteDaEquipeSchema, departamentos, papelDoAcesso, type Acesso, type EscopoDaEquipe, type MembroDaEquipe, type MfaStatus, type PapelDaEquipe } from "@plugga/shared";

import { CampoDeSelecao, CampoDeTexto, estilosDoModal, ModalPadrao } from "../components/clientes/base/modal-padrao";
import { PopupPadrao } from "../components/clientes/base/popup-padrao";
import { FecharModal, Modal } from "../components/modal";
import { areasDoAcesso, entradaDa, inativoDesde, mesEAno, mudarNivel, mudarPapel, nivelDaArea, nomeDaArea, personalizada, quando, resumoDoAcesso, rotuloDoNivel, soNoPrimeiroClique } from "../lib/equipe";
import { MfaError, mfaRequest } from "../lib/mfa-client";
import { ROTULO_DO_PAPEL } from "../lib/organizacao";
import { useSessionUser } from "../lib/use-session-user";
import { Caixinha, FotoDaPessoa, ICONE_DA_AREA, pedirEquipe, SeloDaPessoa, Selinho, textoDoErro, traco } from "./equipe-partes";
import estilos from "./equipe.module.css";
import type { DadosDaNotificacao } from "./notificacao";
import { IconeDoBotao } from "./pecas";
import pecas from "./pecas.module.css";

const SEM_ACESSO: Acesso = { plataforma: null, departamentos: [] };
const ehDePlataforma = (papel: PapelDaEquipe) => papel === "admin" || papel === "desenvolvedor";
const opcoesDePapel = (escopo: EscopoDaEquipe) => escopo.papeisConcediveis.map((papel) => ({ value: papel, label: ROTULO_DO_PAPEL[papel] }));
const emailValido = (email: string) => conviteDaEquipeSchema.shape.email.safeParse(email).success;

function Erro({ children }: { children: string | null }) {
  return children ? <p className={estilos.erro} role="alert"><CircleAlert {...traco} size={16} />{children}</p> : null;
}

/** Plugga/Modal · Convidar pessoa (Figma 265:342620). */
export function ConvidarPessoa({ escopo, aoFechar, aoConvidar, aoFalharNoEnvio }: { escopo: EscopoDaEquipe; aoFechar: () => void; aoConvidar: (email: string) => void; aoFalharNoEnvio: (texto: string) => void }) {
  const { usuario } = useSessionUser();
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [papel, setPapel] = useState<PapelDaEquipe>(escopo.papeisConcediveis.includes("membro") ? "membro" : escopo.papeisConcediveis[0] ?? "leitura");
  const [areas, setAreas] = useState<readonly string[]>([]);
  const [tentou, setTentou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const total = ehDePlataforma(papel);
  const semAreas = !total && areas.length === 0;

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setTentou(true);
    const ator = usuario?.acesso;
    if (!ator || !nome.trim() || !emailValido(email) || semAreas) return;
    const acesso = total ? mudarPapel(SEM_ACESSO, papel, ator)
      : departamentos.filter((area) => areas.includes(area)).reduce((atual, area) => mudarNivel(atual, area, papel as "leitura" | "membro" | "gerente", ator), SEM_ACESSO);
    setEnviando(true);
    setErro(null);
    try {
      await pedirEquipe("/convites", "POST", { email, name: nome.trim(), acesso });
      aoConvidar(email.trim().toLowerCase());
    } catch (falha) {
      const texto = textoDoErro(falha);
      // O cadastro ficou: o que falta é o e-mail, e quem resolve isso é o "Reenviar convite" da lista.
      if (texto.startsWith("Cadastro preservado")) { aoFalharNoEnvio("O convite está na lista. Use Reenviar convite para tentar de novo."); return; }
      setErro(texto);
      setEnviando(false);
    }
  }

  return (
    <ModalPadrao titulo="Convidar pessoa" subtitulo="A pessoa recebe um link por e-mail para criar a senha" icone={UserPlus} larguraDoModal={520} className={estilos.modalSimples} aoFechar={aoFechar} saidaAnimada={!enviando} onSubmit={(evento) => void enviar(evento)}
      rodape={<>
        <FecharModal>{(fechar) => <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={enviando} onClick={fechar}><IconeDoBotao icone={X} />Cancelar</button>}</FecharModal>
        <button type="submit" className={`${pecas.botao} ${pecas.primario}`} disabled={enviando}><IconeDoBotao icone={Mail} ocupado={enviando} />Enviar convite</button>
      </>}>
      <Erro>{erro}</Erro>
      <CampoDeTexto id="convite-nome" rotulo="Nome" icone={User} value={nome} erro={tentou && !nome.trim() ? "Diga o nome da pessoa." : null} maxLength={150} autoComplete="off" autoFocus onChange={(evento) => setNome(evento.target.value)} />
      <CampoDeTexto id="convite-email" rotulo="E-mail" icone={Mail} type="email" value={email} erro={tentou && !emailValido(email) ? "Confira o e-mail." : null} maxLength={254} autoComplete="off" onChange={(evento) => setEmail(evento.target.value)} />
      <CampoDeSelecao id="convite-papel" rotulo="Papel" icone={ShieldCheck} opcoes={opcoesDePapel(escopo)} valor={papel} aoMudar={(valor) => setPapel(valor as PapelDaEquipe)} />
      <fieldset className={estilos.liberadas}>
        <legend className={pecas.soLeitor}>Áreas liberadas</legend>
        <div aria-hidden="true"><strong>Áreas liberadas</strong><span>{total ? "Todas as áreas" : `${areas.length} de ${escopo.departamentos.length} ${areas.length === 1 ? "selecionada" : "selecionadas"}`}</span></div>
        <div className={estilos.gradeDeAreas}>
          {departamentos.filter((area) => escopo.departamentos.includes(area)).map((area) => {
            const Icone = ICONE_DA_AREA[area];
            const marcada = total || areas.includes(area);
            return (
              <label key={area} className={estilos.areaLiberada} data-marcada={marcada || undefined}>
                <span aria-hidden="true"><Icone {...traco} size={12} /></span><b>{nomeDaArea(area)}</b>
                <Caixinha checked={marcada} disabled={total} onChange={(evento) => setAreas(evento.target.checked ? [...areas, area] : areas.filter((id) => id !== area))} />
              </label>
            );
          })}
        </div>
        {tentou && semAreas ? <span className={pecas.erro} role="alert">Escolha ao menos uma área.</span> : null}
      </fieldset>
    </ModalPadrao>
  );
}

/** Cabeçalho, corpo e rodapé dos modais da pessoa (Figma 265:344789). */
function ModalDaPessoa({ membro, aoFechar, travado = false, rodape, children }: { membro: MembroDaEquipe; aoFechar: () => void; travado?: boolean; rodape: ReactNode; children: ReactNode }) {
  return (
    <Modal rotulo={membro.name} largura="media" className={`${estilosDoModal.dialogo} ${estilos.modal}`} saidaAnimada={!travado} aoFechar={() => { if (!travado) aoFechar(); }}>
      <div className={estilos.modalTopo}>
        <FotoDaPessoa membro={membro} tamanho="ficha" />
        <div><div><h2>{membro.name}</h2><SeloDaPessoa status={membro.status} /></div><p>{membro.tipo === "agente_ia" ? "Agente de IA" : membro.email}</p></div>
        <FecharModal>{(fechar) => <button type="button" className={estilosDoModal.fechar} aria-label="Fechar" disabled={travado} onClick={fechar}><X {...traco} size={16} /></button>}</FecharModal>
      </div>
      <div className={estilos.modalCorpo}>{children}</div>
      {rodape}
    </Modal>
  );
}

function Lista({ titulo, icone: Icone, lado, children }: { titulo: string; icone: LucideIcon; lado?: ReactNode; children: ReactNode }) {
  return <section className={estilos.bloco} aria-label={titulo}><div><Icone {...traco} size={16} /><h3>{titulo}</h3>{lado}</div>{children}</section>;
}

function AreasESeguranca({ membro, acesso, aoAjustar, abaixo }: { membro: MembroDaEquipe; acesso: Acesso; aoAjustar?: (() => void) | undefined; abaixo?: ReactNode }) {
  return (
    <div className={estilos.colunas}>
      <Lista titulo="Acesso por área" icone={LayoutDashboard} lado={aoAjustar ? <button type="button" className={estilos.ajustar} onClick={aoAjustar}><SlidersHorizontal {...traco} size={14} />Ajustar</button> : null}>
        <ul>
          {departamentos.map((area) => {
            const Icone = ICONE_DA_AREA[area];
            const nivel = nivelDaArea(acesso, area);
            return (
              <li key={area} data-area=""><Icone {...traco} size={16} /><span>{nomeDaArea(area)}</span>
                {nivel === "nenhum" ? <small>Sem acesso</small> : <>{personalizada(entradaDa(acesso, area)) ? <small>Personalizado</small> : null}<b className={estilos.nivel}>{rotuloDoNivel(nivel)}</b></>}
              </li>
            );
          })}
        </ul>
      </Lista>
      {membro.tipo === "agente_ia" ? null : (
        <Lista titulo="Segurança" icone={ShieldCheck}>
          <ul>
            <li><span>Duas etapas</span><Selinho tom={membro.duasEtapas ? "ativo" : "neutro"}>{membro.duasEtapas ? "Ativa" : "Desativada"}</Selinho></li>
            <li><span>Dispositivo</span><em>{membro.dispositivo ?? "—"}</em></li>
            <li><span>Último acesso</span><em>{membro.ultimoAcessoEm ? quando(membro.ultimoAcessoEm) : "—"}</em></li>
          </ul>
          {abaixo}
        </Lista>
      )}
    </div>
  );
}

/** Detalhes, inativar, reativar e remover as duas etapas (Figma 265:343380, 266:345938, 266:346826, 266:347709). */
export function FichaDaPessoa({ membro, aoFechar, aoEditar, aoAjustarAcesso, aoConcluir, aoAtualizar }: {
  membro: MembroDaEquipe;
  aoFechar: () => void;
  aoEditar: () => void;
  aoAjustarAcesso: (reativar: boolean) => void;
  aoConcluir: (aviso: DadosDaNotificacao) => void;
  aoAtualizar: (aviso: DadosDaNotificacao) => void;
}) {
  const { usuario } = useSessionUser();
  const [confirmando, setConfirmando] = useState<"inativar" | "duasEtapas" | null>(null);
  const [manter, setManter] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Tirar o segundo fator de outra conta é só do desenvolvedor: a API confere de novo.
  const tiraDuasEtapas = membro.duasEtapas && membro.tipo !== "agente_ia" && usuario?.acesso.plataforma === "desenvolvedor" && usuario.id !== membro.id;

  async function agir(caminho: string, aviso: DadosDaNotificacao) {
    setOcupado(true);
    setErro(null);
    try {
      await pedirEquipe(`/${membro.id}/${caminho}`, "POST");
      aoConcluir(aviso);
    } catch (falha) {
      setErro(textoDoErro(falha));
      setOcupado(false);
    }
  }

  const rodape = membro.status === "disabled" && membro.podeReativar ? (
    <div className={estilos.modalRodape}>
      <label className={estilos.manter}><Caixinha checked={manter} onChange={(evento) => setManter(evento.target.checked)} />Manter o acesso anterior: {resumoDoAcesso(membro.acesso)}</label>
      <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoFechar}><IconeDoBotao icone={X} />Cancelar</button>
      <button type="button" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado}
        onClick={() => { if (manter) void agir("reativar", { titulo: "Pessoa reativada", texto: `${membro.name} voltou com o acesso de antes.` }); else aoAjustarAcesso(true); }}>
        <IconeDoBotao icone={manter ? UserPlus : SlidersHorizontal} ocupado={ocupado} />{manter ? "Reativar membro" : "Escolher acesso"}
      </button>
    </div>
  ) : confirmando === "inativar" ? (
    <div className={estilos.modalRodape}>
      <div className={estilos.confirmacao} role="alert">
        <CircleAlert {...traco} size={18} />
        <div><strong>Inativar {membro.name}?</strong><span>A pessoa perde o acesso na hora. O histórico continua salvo.</span></div>
        <div>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={() => setConfirmando(null)}><IconeDoBotao icone={X} />Cancelar</button>
          <button type="button" className={`${pecas.botao} ${pecas.perigo}`} disabled={ocupado} onClick={soNoPrimeiroClique(() => void agir("desativar", { titulo: "Pessoa inativada", texto: `${membro.name} não entra mais no sistema.` }))}><IconeDoBotao icone={LogOut} ocupado={ocupado} />Inativar membro</button>
        </div>
      </div>
    </div>
  ) : confirmando === "duasEtapas" ? (
    <RemoverDuasEtapas membro={membro} aoCancelar={() => setConfirmando(null)} aoRemover={() => { setConfirmando(null); aoAtualizar({ titulo: "Duas etapas removidas", texto: `${membro.name} entra só com a senha até configurar de novo.` }); }} />
  ) : membro.podeDesativar || (membro.podeEditar && membro.status === "active") ? (
    <div className={estilos.modalRodape} data-entre="">
      {membro.podeDesativar ? <button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={() => setConfirmando("inativar")}><IconeDoBotao icone={LogOut} />Inativar membro</button> : <span />}
      {membro.podeEditar ? <button type="button" className={`${pecas.botao} ${pecas.primario}`} onClick={aoEditar}><IconeDoBotao icone={Pencil} />Editar membro</button> : null}
    </div>
  ) : null;

  const terceiro = membro.inativo ? { rotulo: "Inativo desde", valor: inativoDesde(membro.inativo) } : { rotulo: "Último acesso", valor: membro.ultimoAcessoEm ? quando(membro.ultimoAcessoEm) : "Ainda não entrou" };
  return (
    <ModalDaPessoa membro={membro} aoFechar={aoFechar} travado={ocupado} rodape={rodape}>
      <Erro>{erro}</Erro>
      <dl className={estilos.resumo}>
        <div><dt>Papel</dt><dd>{ROTULO_DO_PAPEL[papelDoAcesso(membro.acesso)]}</dd></div>
        <div><dt>Áreas</dt><dd>{areasDoAcesso(membro.acesso)}</dd></div>
        <div><dt>{terceiro.rotulo}</dt><dd>{terceiro.valor}</dd></div>
        <div><dt>Membro desde</dt><dd>{mesEAno(membro.createdAt)}</dd></div>
      </dl>
      <AreasESeguranca membro={membro} acesso={membro.acesso} aoAjustar={membro.podeEditar && membro.status === "active" && !confirmando ? () => aoAjustarAcesso(false) : undefined}
        abaixo={tiraDuasEtapas && !confirmando ? <button type="button" className={estilos.texto} onClick={() => setConfirmando("duasEtapas")}><KeyRound {...traco} size={20} />Remover duas etapas</button> : null} />
    </ModalDaPessoa>
  );
}

/** A API pede o motivo e, se faz tempo, o código do próprio desenvolvedor. */
function RemoverDuasEtapas({ membro, aoCancelar, aoRemover }: { membro: MembroDaEquipe; aoCancelar: () => void; aoRemover: () => void }) {
  const [situacao, setSituacao] = useState<MfaStatus | null>(null);
  const [motivo, setMotivo] = useState("");
  const [codigo, setCodigo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    mfaRequest<MfaStatus>("status").then((valor) => { if (vivo) setSituacao(valor); }).catch((falha: unknown) => { if (vivo) setErro(textoDoErro(falha)); });
    return () => { vivo = false; };
  }, []);

  async function remover(evento: FormEvent) {
    evento.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      if (!situacao?.recentlyVerified) {
        await mfaRequest("confirm", { code: codigo.trim() });
        setSituacao((valor) => valor && { ...valor, recentlyVerified: true });
      }
      await mfaRequest(`users/${encodeURIComponent(membro.id)}/remove`, { reason: motivo.trim() });
      aoRemover();
    } catch (falha) {
      setErro(textoDoErro(falha));
      if (falha instanceof MfaError && falha.status === 403) setSituacao((valor) => valor && { ...valor, recentlyVerified: false });
      setCodigo("");
      setOcupado(false);
    }
  }

  const pode = situacao?.enabled === true;
  return (
    <form className={estilos.modalRodape} onSubmit={(evento) => void remover(evento)}>
      <div className={estilos.confirmacao} data-alta="">
        <div>
          <CircleAlert {...traco} size={18} />
          <div><strong>Remover duas etapas de {membro.name}?</strong>
            <span>{situacao && !pode ? "Para isso, a sua própria conta precisa ter as duas etapas ativas. Ative em Configurações, na aba Segurança." : "A pessoa sai de todos os dispositivos e volta a entrar só com a senha até configurar de novo."}</span></div>
        </div>
        <Erro>{erro}</Erro>
        <div>
          {pode ? <>
            <CampoDeTexto id="motivo-da-remocao" rotulo="Quem pediu e por quê" icone={MessageSquareText} value={motivo} maxLength={500} autoFocus disabled={ocupado} onChange={(evento) => setMotivo(evento.target.value)} />
            {situacao.recentlyVerified ? null : <CampoDeTexto id="codigo-da-remocao" rotulo="Seu código do aplicativo" icone={KeyRound} value={codigo} autoComplete="one-time-code" maxLength={32} disabled={ocupado} onChange={(evento) => setCodigo(evento.target.value)} />}
          </> : null}
          <div>
            <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoCancelar}><IconeDoBotao icone={X} />Cancelar</button>
            {pode ? <button type="submit" className={`${pecas.botao} ${pecas.perigo}`} disabled={ocupado || motivo.trim().length < 10 || (!situacao.recentlyVerified && !codigo.trim())}><IconeDoBotao icone={Trash2} ocupado={ocupado} />Remover duas etapas</button> : null}
          </div>
        </div>
      </div>
    </form>
  );
}

/** Editar membro (Figma 266:344995) e "Editar papel e áreas" do convite. */
export function EditarPessoa({ membro, escopo, aoFechar, aoAjustarAcesso, aoConcluir }: {
  membro: MembroDaEquipe;
  escopo: EscopoDaEquipe;
  aoFechar: () => void;
  aoAjustarAcesso: (nome: string, acesso: Acesso) => void;
  aoConcluir: (aviso: DadosDaNotificacao) => void;
}) {
  const { usuario } = useSessionUser();
  const papelDeAntes = papelDoAcesso(membro.acesso);
  const [nome, setNome] = useState(membro.name);
  const [acesso, setAcesso] = useState(membro.acesso);
  const [papel, setPapel] = useState(papelDeAntes);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const agente = membro.tipo === "agente_ia";
  const mudouOAcesso = JSON.stringify(acesso) !== JSON.stringify(membro.acesso);
  // Quem era de plataforma não tinha áreas: o papel novo só vale depois de escolhê-las.
  const faltamAreas = acesso.plataforma === null && acesso.departamentos.length === 0;
  const semMudanca = nome.trim() === membro.name && !mudouOAcesso;
  const ajustar = () => aoAjustarAcesso(nome.trim() || membro.name, acesso);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (faltamAreas) { ajustar(); return; }
    setOcupado(true);
    setErro(null);
    try {
      await pedirEquipe(`/${membro.id}`, "PATCH", { name: nome.trim(), ...(mudouOAcesso ? { acesso } : {}) });
      aoConcluir({ titulo: "Alterações salvas", texto: mudouOAcesso && membro.status === "active" ? `${nome.trim()} recebe um e-mail avisando do novo acesso.` : `Os dados de ${nome.trim()} foram atualizados.` });
    } catch (falha) {
      setErro(textoDoErro(falha));
      setOcupado(false);
    }
  }

  const opcoes = opcoesDePapel(escopo);
  if (!opcoes.some((opcao) => opcao.value === papelDeAntes)) opcoes.unshift({ value: papelDeAntes, label: ROTULO_DO_PAPEL[papelDeAntes] });
  return (
    <ModalDaPessoa membro={membro} aoFechar={aoFechar} travado={ocupado} rodape={(
      <form id="editar-pessoa" className={estilos.modalRodape} onSubmit={(evento) => void salvar(evento)}>
        <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoFechar}><IconeDoBotao icone={X} />Cancelar</button>
        <button type="submit" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado || !nome.trim() || semMudanca}><IconeDoBotao icone={faltamAreas ? SlidersHorizontal : Save} ocupado={ocupado} />{faltamAreas ? "Escolher áreas" : "Salvar alterações"}</button>
      </form>
    )}>
      <Erro>{erro}</Erro>
      <div className={estilos.formulario}>
        <CampoDeTexto id="pessoa-nome" form="editar-pessoa" rotulo="Nome" icone={User} value={nome} erro={nome.trim() ? null : "Diga o nome da pessoa."} maxLength={150} autoComplete="off" disabled={ocupado} onChange={(evento) => setNome(evento.target.value)} />
        <CampoDeTexto id="pessoa-email" className={estilos.bloqueado} rotulo="E-mail" icone={Mail} value={agente ? "Agente de IA" : membro.email} disabled readOnly />
        <CampoDeSelecao id="pessoa-papel" rotulo="Papel" icone={ShieldCheck} opcoes={opcoes} valor={papel} desabilitado={ocupado || agente || !usuario} aoMudar={(valor) => {
          if (!usuario) return;
          const novo = valor as PapelDaEquipe;
          setPapel(novo);
          // Voltar ao papel de antes devolve o acesso como estava, com a personalização.
          setAcesso(novo === papelDeAntes ? membro.acesso : mudarPapel(membro.acesso, novo, usuario.acesso));
        }} />
      </div>
      <AreasESeguranca membro={membro} acesso={acesso} aoAjustar={ocupado || acesso.plataforma !== null ? undefined : ajustar} />
    </ModalDaPessoa>
  );
}

/** Remover da equipe: o pop-up de confirmação do sistema (Figma 343:270594), como em "Remover contato" do CRM. */
export function RemoverPessoa({ membro, aoVoltar, aoRemover }: { membro: MembroDaEquipe; aoVoltar: () => void; aoRemover: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function remover() {
    setOcupado(true);
    setErro(null);
    try {
      await pedirEquipe(`/${membro.id}/remover`, "POST");
      aoRemover();
    } catch (falha) {
      setErro(textoDoErro(falha));
      setOcupado(false);
    }
  }

  return (
    <PopupPadrao titulo={`Remover ${membro.name}?`} mensagem={<>A pessoa perde o acesso na hora.<br />O histórico continua salvo.</>}
      registros={[{ titulo: membro.name, detalhe: membro.tipo === "agente_ia" ? "Agente de IA" : membro.email }]}
      rotuloDaAcao="Remover" acaoDesabilitada={ocupado} aoConfirmar={soNoPrimeiroClique(() => void remover())} aoVoltar={() => { if (!ocupado) aoVoltar(); }}>
      <Erro>{erro}</Erro>
    </PopupPadrao>
  );
}

/** "Cancelar convite?" no celular (Figma 265:343120); no computador a confirmação é a faixa na linha. */
export function PopupDePerigo({ titulo, texto, voltar, acao, icone, aoVoltar, aoConfirmar }: { titulo: string; texto: string; voltar: string; acao: string; icone: LucideIcon; aoVoltar: () => void; aoConfirmar: () => Promise<void> }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <Modal rotulo={titulo} largura="estreita" className={`${estilosDoModal.dialogo} ${estilos.popup}`} saidaAnimada={!ocupado} aoFechar={() => { if (!ocupado) aoVoltar(); }}>
      <div className={estilos.popupCorpo}>
        <span aria-hidden="true"><CircleAlert {...traco} size={20} /></span>
        <h2>{titulo}</h2>
        <p>{texto}</p>
        <Erro>{erro}</Erro>
        <div>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoVoltar}><IconeDoBotao icone={ArrowLeft} />{voltar}</button>
          <button type="button" className={`${pecas.botao} ${pecas.perigo}`} disabled={ocupado} onClick={soNoPrimeiroClique(() => {
            setOcupado(true);
            aoConfirmar().catch((falha: unknown) => { setErro(textoDoErro(falha)); setOcupado(false); });
          })}><IconeDoBotao icone={icone} ocupado={ocupado} />{acao}</button>
        </div>
      </div>
    </Modal>
  );
}

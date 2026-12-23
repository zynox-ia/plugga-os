"use client";

import { ArrowLeft, ArrowRight, Check, CircleAlert, Info, LayoutDashboard, ListChecks, SlidersHorizontal, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { alcancaTela, departamentos, podeNoRecurso, recursosDoDepartamento, telaDoRecurso, type Departamento } from "@plugga/shared";

import { ACOES_NA_TABELA, acaoExiste, devolverArea, entradaDa, mudancasDoAcesso, mudarNivel, mudarPermissao, NIVEIS, nivelDaArea, nomeDaArea, personalizada, primeiroNome, RECURSOS, rotuloDoNivel, temPermissao, type Mudanca } from "../lib/equipe";
import { useSessionUser } from "../lib/use-session-user";
import { Caixinha, ICONE_DA_AREA, iconeDoRecurso, pedirEquipe, textoDoErro, traco, type Rascunho } from "./equipe-partes";
import estilos from "./equipe.module.css";
import type { DadosDaNotificacao } from "./notificacao";
import { Aviso, Cartao, IconeDoBotao } from "./pecas";
import pecas from "./pecas.module.css";

type PaginaDeAjuste = { tipo: "areas" } | { tipo: "recursos"; area: Departamento };
type Pagina = PaginaDeAjuste | { tipo: "revisar"; de: PaginaDeAjuste };
const AREAS: PaginaDeAjuste = { tipo: "areas" };

/** Acesso por área, permissões por recurso e revisão (Figma 262:324322, 262:325278 e 262:327603). Nada é salvo antes da revisão. */
export function AcessoDaPessoa({ rascunho, aoMudar, aoVoltar, aoConcluir }: { rascunho: Rascunho; aoMudar: (rascunho: Rascunho) => void; aoVoltar: () => void; aoConcluir: (aviso: DadosDaNotificacao) => void }) {
  const { usuario } = useSessionUser();
  const [pagina, setPagina] = useState<Pagina>(AREAS);
  const { membro, acesso, nome } = rascunho;
  if (!usuario) return null;
  const ator = usuario.acesso;
  const mudancas = mudancasDoAcesso(membro.acesso, acesso);
  const semAreas = acesso.plataforma === null && acesso.departamentos.length === 0;

  if (pagina.tipo === "revisar") {
    return <Revisao rascunho={rascunho} mudancas={mudancas} aoAjustar={() => setPagina(pagina.de)} aoVoltar={aoVoltar} aoConcluir={aoConcluir} />;
  }

  const barra = (
    <Barra mudancas={mudancas} aviso={semAreas ? "Deixe ao menos uma área liberada. Para tirar todo o acesso, inative a pessoa." : null} sempre={rascunho.reativar || nome !== membro.name}
      aoCancelar={aoVoltar} aoRevisar={() => setPagina({ tipo: "revisar", de: pagina })} />
  );

  const entrada = pagina.tipo === "recursos" ? entradaDa(acesso, pagina.area) : undefined;
  if (pagina.tipo === "recursos" && entrada) {
    const { area } = pagina;
    const antes = entradaDa(membro.acesso, area);
    return (
      <>
        <Voltar aoVoltar={() => setPagina(AREAS)}>Voltar para Acesso por área</Voltar>
        <Cartao icone={SlidersHorizontal} titulo={`Permissões ${area === "crm" || area === "financeiro" ? "no" : "em"} ${nomeDaArea(area)}`} descricao={`${nome} · nível ${rotuloDoNivel(entrada.nivel)}${personalizada(entrada) ? ", personalizado" : ""}`}>
          <div className={estilos.recursos} role="table" aria-label={`Permissões em ${nomeDaArea(area)}`}>
            <div role="row"><span role="columnheader">Recurso</span>{ACOES_NA_TABELA.map(({ acao, rotulo }) => <span key={acao} role="columnheader">{rotulo}</span>)}</div>
            {recursosDoDepartamento(area).map((recurso) => {
              const Icone = iconeDoRecurso(recurso, area);
              const { nome: titulo, descricao } = RECURSOS[recurso];
              return (
                <div key={recurso} role="row">
                  <div role="cell"><span aria-hidden="true"><Icone {...traco} size={14} /></span><div><strong>{titulo}</strong><small>{descricao}</small></div></div>
                  {ACOES_NA_TABELA.map(({ acao, rotulo }) => {
                    if (!acaoExiste(recurso, acao, entrada.nivel)) {
                      return <span key={acao} role="cell" data-vazia=""><span aria-hidden="true">–</span><span className={pecas.soLeitor}>Não se aplica</span></span>;
                    }
                    const ligada = temPermissao(entrada, recurso, acao);
                    const tinha = antes !== undefined && acaoExiste(recurso, acao, antes.nivel) && temPermissao(antes, recurso, acao);
                    const doAtor = acao === "ver" ? alcancaTela(ator, telaDoRecurso(recurso)) : podeNoRecurso(ator, recurso, acao);
                    return (
                      <span key={acao} role="cell">
                        <label data-mudou={ligada !== tinha || undefined}>
                          <Caixinha aria-label={`${rotulo} em ${titulo}`} checked={ligada} disabled={!doAtor && !ligada} onChange={(evento) => aoMudar({ ...rascunho, acesso: mudarPermissao(acesso, area, recurso, acao, evento.target.checked) })} />
                          <span aria-hidden="true">{rotulo}</span>
                        </label>
                      </span>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {barra}
        </Cartao>
      </>
    );
  }

  return (
    <>
      <Voltar aoVoltar={aoVoltar}>{`Voltar para ${nome}`}</Voltar>
      <Cartao icone={LayoutDashboard} titulo="Acesso por área" descricao={`${nome} · escolha o nível em cada área`}>
        <ul className={estilos.niveis}>
          {departamentos.map((area) => {
            const Icone = ICONE_DA_AREA[area];
            const nivel = nivelDaArea(acesso, area);
            const antes = nivelDaArea(membro.acesso, area);
            // O gestor só mexe nas áreas que gere, e não faz outro gestor. O agente de IA fica no nível dele.
            const minha = (ator.plataforma !== null || nivelDaArea(ator, area) === "gerente") && membro.tipo !== "agente_ia";
            return (
              <li key={area}>
                <span className={estilos.iconeDaArea} aria-hidden="true"><Icone {...traco} size={13} /></span>
                <strong>{nomeDaArea(area)}</strong>
                <div className={estilos.filtros} role="radiogroup" aria-label={`Nível em ${nomeDaArea(area)}`}>
                  {NIVEIS.map(({ valor, rotulo }) => (
                    <label key={valor} data-mudou={valor === nivel && nivel !== antes ? "" : undefined}>
                      <input type="radio" name={`nivel-${area}`} checked={valor === nivel} disabled={!minha || (valor === "gerente" && ator.plataforma === null)}
                        // Voltar ao nível de antes devolve a área como estava, com a personalização.
                        onChange={() => aoMudar({ ...rascunho, acesso: valor === antes && membro.acesso.plataforma === null ? devolverArea(acesso, membro.acesso, area) : mudarNivel(acesso, area, valor, ator) })} />
                      <span>{rotulo}</span>
                    </label>
                  ))}
                </div>
                {nivel !== "nenhum" && minha ? <button type="button" className={estilos.texto} aria-label={`Personalizar ${nomeDaArea(area)}`} onClick={() => setPagina({ tipo: "recursos", area })}><SlidersHorizontal {...traco} size={20} />Personalizar</button> : <span className={estilos.espaco} />}
              </li>
            );
          })}
        </ul>
        {barra}
      </Cartao>
    </>
  );
}

function Voltar({ aoVoltar, children }: { aoVoltar: () => void; children: ReactNode }) {
  return <button type="button" className={`${estilos.texto} ${estilos.voltar}`} onClick={aoVoltar}><ArrowLeft {...traco} size={20} />{children}</button>;
}

function Barra({ mudancas, aviso, sempre, aoCancelar, aoRevisar }: { mudancas: Mudanca[]; aviso: string | null; sempre: boolean; aoCancelar: () => void; aoRevisar: () => void }) {
  const n = mudancas.length;
  if (n === 0 && !sempre && !aviso) return null;
  return (
    <div className={estilos.barra} role="status">
      <CircleAlert {...traco} size={18} />
      <div>
        <strong>{n === 0 ? "Sem mudança nas áreas" : `${n} ${n === 1 ? "alteração não salva" : "alterações não salvas"}`}</strong>
        <span>{aviso ?? (n === 0 ? "Revise para confirmar." : mudancas.slice(0, 2).map((item) => item.frase).join(" ") + (n > 2 ? ` E mais ${n - 2}.` : ""))}</span>
      </div>
      <div>
        <button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={aoCancelar}><IconeDoBotao icone={X} />Cancelar</button>
        <button type="button" className={`${pecas.botao} ${pecas.primario}`} disabled={aviso !== null} onClick={aoRevisar}><IconeDoBotao icone={ArrowRight} />Revisar alterações</button>
      </div>
    </div>
  );
}

function Revisao({ rascunho, mudancas, aoAjustar, aoVoltar, aoConcluir }: { rascunho: Rascunho; mudancas: Mudanca[]; aoAjustar: () => void; aoVoltar: () => void; aoConcluir: (aviso: DadosDaNotificacao) => void }) {
  const { membro, nome, acesso, reativar } = rascunho;
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const linhas: Omit<Mudanca, "frase">[] = [
    ...(reativar ? [{ chave: "conta", titulo: "Conta", detalhe: "Situação da pessoa", de: "Inativa", para: "Ativa" }] : []),
    ...(nome !== membro.name ? [{ chave: "nome", titulo: "Nome", detalhe: "Como aparece no sistema", de: membro.name, para: nome }] : []),
    ...mudancas,
  ];
  const pessoa = primeiroNome(nome);

  async function confirmar() {
    setOcupado(true);
    setErro(null);
    try {
      if (reativar) await pedirEquipe(`/${membro.id}/reativar`, "POST", { acesso });
      else await pedirEquipe(`/${membro.id}`, "PATCH", { name: nome, ...(mudancas.length > 0 ? { acesso } : {}) });
      aoConcluir(reativar ? { titulo: "Pessoa reativada", texto: `${nome} já pode entrar com o novo acesso.` } : { titulo: "Acesso atualizado", texto: `O novo acesso de ${nome} já está valendo.` });
    } catch (falha) {
      setErro(textoDoErro(falha));
      setOcupado(false);
    }
  }

  const nota = membro.status === "active" && mudancas.length > 0 ? `${pessoa} recebe um e-mail avisando do novo acesso. Vale a partir do próximo carregamento da página.`
    : membro.status === "invited" ? `Vale quando ${pessoa} aceitar o convite.` : `Vale assim que ${pessoa} entrar no sistema.`;
  return (
    <>
      <Voltar aoVoltar={aoVoltar}>{`Voltar para ${nome}`}</Voltar>
      <Cartao icone={ListChecks} titulo="Revisar alterações" descricao={`${nome} · confira antes de confirmar`}>
        <ul className={estilos.revisao}>
          {linhas.map((item) => (
            <li key={item.chave}><div><strong>{item.titulo}</strong><span>{item.detalhe}</span></div>
              <div><span className={estilos.etiqueta}>{item.de}</span><ArrowRight {...traco} size={14} /><span className={pecas.soLeitor}>passa para</span><span className={estilos.nivel}>{item.para}</span></div></li>
          ))}
        </ul>
        <p className={estilos.nota}><Info {...traco} size={20} />{nota}</p>
        {erro ? <Aviso tom="erro" titulo="As alterações não foram salvas">{erro}</Aviso> : null}
        <div className={estilos.acoesDaRevisao}>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoAjustar}><IconeDoBotao icone={ArrowLeft} />Voltar e ajustar</button>
          <button type="button" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado || linhas.length === 0} onClick={() => void confirmar()}><IconeDoBotao icone={Check} ocupado={ocupado} />Confirmar alterações</button>
        </div>
      </Cartao>
    </>
  );
}

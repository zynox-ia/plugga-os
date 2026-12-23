"use client";

import { ArrowUpRight, Check, CircleAlert, Info, LogOut, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ModalPadrao } from "../components/clientes/base/modal-padrao";
import { FecharModal, Modal } from "../components/modal";
import { IconeDoBotao } from "./pecas";
import pecas from "./pecas.module.css";
import { LogoDaIntegracao, type Logo } from "./integracao-cartao";
import estilos from "./integracao-janelas.module.css";
import { soNoPrimeiroClique } from "../lib/equipe";

const traco = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/** A marca da ferramenta no lugar do ícone verde do modal padrão. */
const marca = (logo: Logo) => (() => <LogoDaIntegracao logo={logo} />) as unknown as LucideIcon;

/** Plugga/Modal das integrações (Figma 268:354586): marca, título, conteúdo e rodapé à direita. */
export function JanelaDaIntegracao({ logo, titulo, subtitulo, largura = 520, aoFechar, rodape, children }: {
  logo: Logo;
  titulo: string;
  subtitulo: string;
  largura?: number;
  aoFechar: () => void;
  rodape?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ModalPadrao titulo={titulo} subtitulo={subtitulo} icone={marca(logo)} larguraDoModal={largura} className={estilos.janela} aoFechar={aoFechar} rodape={rodape} rodapeCheioNoMobile>
      {children}
    </ModalPadrao>
  );
}

/** Cancelar + a ação principal com a seta de "sai do sistema". */
export function RodapeDeConexao({ rotulo, icone = ArrowUpRight, ocupado = false, aoContinuar, cancelar = "Cancelar" }: { rotulo?: string; icone?: LucideIcon; ocupado?: boolean; aoContinuar?: () => void; cancelar?: string }) {
  return (
    <>
      <FecharModal>{(fechar) => <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={fechar}><IconeDoBotao icone={X} />{cancelar}</button>}</FecharModal>
      {rotulo && aoContinuar ? <button type="button" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado} onClick={aoContinuar}><IconeDoBotao icone={icone} ocupado={ocupado} />{rotulo}</button> : null}
    </>
  );
}

/** "A Plugga vai poder:" e a lista com a marca verde. */
export function Permissoes({ itens }: { itens: readonly string[] }) {
  return (
    <section className={estilos.permissoes} aria-label="A Plugga vai poder">
      <h3>A Plugga vai poder:</h3>
      <ul>{itens.map((item) => <li key={item}><span aria-hidden="true"><Check {...traco} size={12} /></span>{item}</li>)}</ul>
    </section>
  );
}

/** Plugga/Aviso (Figma 268:354558): informação em verde, ou o erro e o "ainda não" da ação. */
export function AvisoDaJanela({ tom = "informacao", children }: { tom?: "informacao" | "atencao" | "erro"; children: ReactNode }) {
  const Icone = tom === "informacao" ? Info : CircleAlert;
  return <p className={estilos.aviso} data-tom={tom} role={tom === "informacao" ? undefined : "alert"}><Icone {...traco} size={20} />{children}</p>;
}

/** Os passos numerados (Figma 268:357337). */
export function Passos({ itens, contorno = false }: { itens: readonly { titulo: string; detalhe?: ReactNode }[]; contorno?: boolean }) {
  return (
    <ol className={estilos.passos} data-contorno={contorno || undefined}>
      {itens.map((item, indice) => <li key={item.titulo}><span aria-hidden="true">{indice + 1}</span><div><strong>{item.titulo}</strong>{item.detalhe ? <div>{item.detalhe}</div> : null}</div></li>)}
    </ol>
  );
}

/** Confirmação curta de desconectar (Figma 268:360102): ícone vermelho, pergunta e as duas ações. */
export function DesconectarConta({ nome, texto, ocupado, erro, aoCancelar, aoConfirmar }: { nome: string; texto: string; ocupado: boolean; erro: string | null; aoCancelar: () => void; aoConfirmar: () => void }) {
  const titulo = `Desconectar ${nome}?`;
  return (
    <Modal rotulo={titulo} largura="estreita" className={estilos.desconectar} saidaAnimada={!ocupado} aoFechar={() => { if (!ocupado) aoCancelar(); }}>
      <div className={estilos.desconectarCorpo}>
        <div><span aria-hidden="true"><LogOut {...traco} size={20} /></span><div><h2>{titulo}</h2><p>{texto}</p></div></div>
        {erro ? <AvisoDaJanela tom="erro">{erro}</AvisoDaJanela> : null}
        <div>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoCancelar}><IconeDoBotao icone={X} />Cancelar</button>
          <button type="button" className={`${pecas.botao} ${pecas.perigo}`} disabled={ocupado} onClick={soNoPrimeiroClique(aoConfirmar)}><IconeDoBotao icone={LogOut} ocupado={ocupado} />Desconectar</button>
        </div>
      </div>
    </Modal>
  );
}

"use client";

import type { LucideIcon } from "lucide-react";
import Image from "next/image";
import type { ComponentType, ReactNode } from "react";

import { Alert, Dialog, type Tone } from "../components/ui";
import styles from "./integracoes.module.css";

export type SeloDaIntegracao = { tom: Tone; texto: string };

export type IconeDaIntegracao = ComponentType<{ size?: number; "aria-hidden"?: boolean }>;

/** Marcas exportadas do Figma (268:352450), em `public/brand/integracoes`. */
const LOGOS = { "google-agenda": 25, telegram: 22, whatsapp: 20, gmail: 20, "google-drive": 20, meta: 20 } as const;
export type Logo = keyof typeof LOGOS;

export function LogoDaIntegracao({ logo, Icone }: { logo?: Logo; Icone?: IconeDaIntegracao }) {
  return (
    <span className={styles.logo} aria-hidden="true">
      {logo ? <Image src={`/brand/integracoes/${logo}.svg`} alt="" width={LOGOS[logo]} height={LOGOS[logo]} unoptimized /> : Icone ? <Icone size={20} /> : null}
    </span>
  );
}

/** O que o botão do cartão faz: sempre a ação mais provável do estado atual, direto. */
export type AcaoDoCartao = {
  rotulo: string;
  icone?: LucideIcon;
  /** Verdadeiro para a ação principal (conectar, ligar); falso para gerenciar o que já existe. */
  destaque?: boolean;
  carregando?: boolean;
  desabilitada?: boolean;
  aoClicar: () => void;
};

/** O modal aberto no momento, já montado pela integração para o estado em que ela está. */
export type JanelaDaIntegracao = {
  titulo: string;
  descricao: string;
  /** Confirmação de algo destrutivo (cabeçalho vermelho). */
  perigo?: boolean;
  /** Texto do botão da esquerda: "Fechar" quando só se olha, "Cancelar" quando há o que descartar. */
  textoFechar?: string;
  /** Os botões da direita: a ação do formulário ou as ações de quem gerencia. */
  rodape?: ReactNode;
  aoFechar: () => void;
  conteudo: ReactNode;
};

/**
 * O cartão de toda integração (Figma 268:353177): marca, selo do estado, o que ela é, um quadro com os dados do momento e
 * UM botão com a ação mais provável: "Conectar" abre a conexão; "Gerenciar" abre os dados com as ações no rodapé. Quando a
 * ação não precisa de tela, o resultado aparece na própria linha do cartão, em `alerta`.
 */
export function CartaoDeIntegracao({ nome, logo, Icone, descricao, selo, resumo, dados, alerta, acao, secundaria, janela }: {
  nome: string;
  /** Marca colorida da ferramenta; sem ela, vale o `Icone`. */
  logo?: Logo;
  Icone?: IconeDaIntegracao;
  descricao: string;
  selo: SeloDaIntegracao;
  /** Uma linha curta com o essencial do estado; vira a linha "Situação" quando não há `dados`. */
  resumo?: string;
  dados?: readonly (readonly [string, string])[];
  /** Falha ou aviso de uma ação sem modal: aparece abaixo dos dados. */
  alerta?: string | null;
  acao: AcaoDoCartao;
  /** Ação de texto ao lado da principal (Figma 268:355163: Configurar e Desconectar); com ela, a principal deixa de ocupar a largura toda. */
  secundaria?: AcaoDoCartao;
  janela?: JanelaDaIntegracao | null;
}) {
  const IconeDaAcao = acao.icone;
  return (
    <article className={styles.cartao} aria-label={nome}>
      <div className={styles.topo}>
        <LogoDaIntegracao logo={logo} Icone={Icone} />
        <span className={styles.selo} data-tom={selo.tom}><i aria-hidden="true" />{selo.texto}</span>
      </div>
      <div className={styles.titulo}><h3>{nome}</h3><p>{descricao}</p></div>
      <dl className={styles.dados}>
        {(dados ?? [["Situação", resumo ?? "—"] as const]).map(([rotulo, valor]) => <div key={rotulo}><dt>{rotulo}</dt><dd title={valor}>{valor}</dd></div>)}
      </dl>
      {alerta ? <p className={styles.aviso} role="alert">{alerta}</p> : null}
      <div className={styles.acoesDoCartao} data-par={secundaria ? "" : undefined}>
        <button type="button" className={styles.botao} disabled={acao.desabilitada || acao.carregando} aria-busy={acao.carregando || undefined} onClick={acao.aoClicar}>
          {IconeDaAcao ? <IconeDaAcao size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}{acao.rotulo}
        </button>
        {secundaria ? (
          <button type="button" className={styles.botaoDeTexto} disabled={secundaria.desabilitada} onClick={secundaria.aoClicar}>
            {secundaria.icone ? <secundaria.icone size={20} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}{secundaria.rotulo}
          </button>
        ) : null}
      </div>

      {janela ? (
        <Dialog title={janela.titulo} description={janela.descricao} icon={Icone ? <Icone size={20} aria-hidden /> : undefined} variant={janela.perigo ? "danger" : "default"} size="estreita"
          cancelText={janela.textoFechar ?? "Fechar"} onClose={janela.aoFechar} footer={janela.rodape}>
          {janela.conteudo}
        </Dialog>
      ) : null}
    </article>
  );
}

/**
 * Os avisos que toda integração repete no topo do modal: falha ao ler, resultado da
 * última ação, erro da ação em curso e as duas condições do cofre.
 */
export function AvisosDaIntegracao({
  falhaAoLer,
  aviso,
  erro,
  cofreConfigurado,
  ilegivel,
}: {
  falhaAoLer?: string | null;
  aviso?: string | null;
  erro?: string | null;
  cofreConfigurado?: boolean;
  /** Título e texto do aviso de "guardado e não lê mais", quando a linha do cofre ficou ilegível. */
  ilegivel?: { titulo: string; texto: string } | null;
}) {
  return (
    <>
      {falhaAoLer ? <Alert tone="danger" title={falhaAoLer} /> : null}
      {aviso ? <Alert tone="success" title={aviso} /> : null}
      {erro ? <Alert tone="danger" title={erro} /> : null}
      {cofreConfigurado === false ? (
        <Alert tone="warning" title="O cofre não está pronto">
          Falta a variável <code>SECRETS_ENCRYPTION_KEY</code> no ambiente da API. Gere com{" "}
          <code>openssl rand -base64 32</code> e reinicie a API antes de conectar.
        </Alert>
      ) : null}
      {ilegivel ? <Alert tone="warning" title={ilegivel.titulo}>{ilegivel.texto}</Alert> : null}
    </>
  );
}

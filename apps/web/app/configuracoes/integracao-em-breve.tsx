"use client";

import { ChevronDown, Clock, FolderOpen, Kanban, QrCode } from "lucide-react";
import { useState, type ReactNode } from "react";

import { type Logo } from "./integracao-cartao";
import { AvisoDaJanela, JanelaDaIntegracao, Passos, Permissoes, RodapeDeConexao } from "./integracao-janelas";
import estilos from "./integracao-janelas.module.css";

const traco = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

export type EmBreve = "Telegram" | "WhatsApp Business" | "Gmail" | "Google Drive" | "Meta Lead Ads";

/** Escolha que só faz sentido depois de conectar: aparece como no Figma, sem opções. */
function EscolhaDepois({ rotulo, icone }: { rotulo: string; icone: ReactNode }) {
  return <div className={estilos.campo}><label>{rotulo}</label><div aria-disabled="true">{icone}<span>Escolha depois de conectar</span><ChevronDown {...traco} size={16} /></div></div>;
}

type Desenho = { logo: Logo; titulo: string; subtitulo: string; acao?: string; largura?: number; conteudo: ReactNode };

const DESENHOS: Record<EmBreve, Desenho> = {
  // Figma 268:356548. O código do bot só existe quando a ligação pessoal existir.
  Telegram: {
    logo: "telegram", titulo: "Conectar Telegram", subtitulo: "Receba os avisos da Plugga no Telegram", acao: "Abrir Telegram",
    conteudo: <Passos itens={[
      { titulo: "Abra o Telegram e procure o bot da Plugga" },
      { titulo: "Envie este código para o bot", detalhe: <div className={estilos.codigo} data-vazio="">O código aparece aqui</div> },
      { titulo: "A conexão é confirmada aqui", detalhe: <span className={estilos.esperando}><Clock {...traco} size={16} />Aguardando sua mensagem…</span> },
    ]} />,
  },
  // Figma 268:364644. Sem QR de mentira: a caixa mostra onde ele vai aparecer.
  "WhatsApp Business": {
    logo: "whatsapp", titulo: "Conectar WhatsApp", subtitulo: "Leia o QR Code com o celular da empresa", largura: 580,
    conteudo: (
      <>
        <div className={estilos.qr}>
          {/* Onde o QR aparece; enquanto a conexão não existe, a própria caixa diz isso. */}
          <div className={estilos.qrCaixa}><div><QrCode {...traco} size={40} /></div><span role="status"><Clock {...traco} size={16} />Ainda não disponível</span></div>
          <div>
            <Passos contorno itens={[
              { titulo: "Abra o WhatsApp", detalhe: "No celular da empresa" },
              { titulo: "Vá em Aparelhos conectados", detalhe: "Em Mais opções ou Configurações" },
              { titulo: "Toque em Conectar aparelho", detalhe: "E aponte a câmera para o código" },
            ]} />
            <RodapeDeConexao />
          </div>
        </div>
        <AvisoDaJanela>Conexão não oficial pelo WhatsApp Web. Mantenha o celular com internet.</AvisoDaJanela>
      </>
    ),
  },
  // Figma 268:366226.
  Gmail: {
    logo: "gmail", titulo: "Conectar Gmail", subtitulo: "Propostas e e-mails no CRM", acao: "Continuar com Google",
    conteudo: <><Permissoes itens={["Enviar propostas pelo seu e-mail", "Registrar as respostas no histórico do cliente"]} /><AvisoDaJanela>A Plugga só lê e-mails trocados com clientes do CRM.</AvisoDaJanela></>,
  },
  // Figma 268:367731.
  "Google Drive": {
    logo: "google-drive", titulo: "Conectar Google Drive", subtitulo: "Contratos, projetos e fotos de obra", acao: "Continuar com Google",
    conteudo: <><EscolhaDepois rotulo="Pasta principal" icone={<FolderOpen {...traco} size={16} />} /><Permissoes itens={["Salvar contratos e propostas assinadas", "Criar uma pasta por cliente e por obra"]} /></>,
  },
  // Figma 268:369279.
  "Meta Lead Ads": {
    logo: "meta", titulo: "Conectar Meta Lead Ads", subtitulo: "Leads do Facebook e Instagram no CRM", acao: "Continuar com Meta",
    conteudo: <><EscolhaDepois rotulo="Etapa de entrada dos leads" icone={<Kanban {...traco} size={16} />} /><Permissoes itens={["Trazer os leads dos formulários de anúncio", "Avisar o responsável quando chegar lead novo"]} /></>,
  },
};

/** Os modais do Figma das integrações que ainda não existem: a ação final avisa em vez de fingir que conectou. */
export function ConectarEmBreve({ qual, aoFechar }: { qual: EmBreve; aoFechar: () => void }) {
  const [tentou, setTentou] = useState(false);
  const { logo, titulo, subtitulo, acao, largura, conteudo } = DESENHOS[qual];
  // Sem ação final (WhatsApp), o Cancelar fica no próprio desenho e não há rodapé.
  const indisponivel = <AvisoDaJanela tom="atencao">A conexão com {qual} ainda não está disponível.</AvisoDaJanela>;
  return (
    <JanelaDaIntegracao logo={logo} titulo={titulo} subtitulo={subtitulo} largura={largura} aoFechar={aoFechar}
      {...(acao ? { rodape: <RodapeDeConexao rotulo={acao} aoContinuar={() => setTentou(true)} /> } : {})}>
      {conteudo}
      {tentou ? indisponivel : null}
    </JanelaDaIntegracao>
  );
}

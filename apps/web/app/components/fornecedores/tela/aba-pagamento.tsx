"use client";

import { rotulosDaFormaDePagamento, type DadosDePagamentoRevelados, type FormaDePagamento, type Fornecedor } from "@plugga/shared";
import { ArrowLeftRight, ClipboardList, CreditCard, Eye, EyeOff, FileText, ShieldCheck, Zap, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { ICONE } from "../../compras/tela/pecas";
import estilos from "./janela-detalhes.module.css";

export const ICONE_DA_FORMA: Record<FormaDePagamento, LucideIcon> = { pix: Zap, boleto: FileText, cartao_credito: CreditCard, transferencia: ArrowLeftRight };

type Campo = "pix" | "banco";
type Revelar = (motivo: "mostrar" | "copiar", campo: Campo) => Promise<DadosDePagamentoRevelados | null>;

/**
 * Pagamento (Figma 02I): a ficha só recebe a versão mascarada. Cada Mostrar e
 * cada Copiar pedem o completo à API, que grava quem pediu, quando e por quê;
 * nada fica guardado no navegador, e Ocultar descarta o valor mostrado.
 */
export function AbaPagamento({ fornecedor: f, aoRevelar, aoCopiar }: { fornecedor: Fornecedor; aoRevelar: Revelar; aoCopiar: (texto: string, rotulo: string) => void }) {
  const [mostrados, setMostrados] = useState<{ pix?: string; banco?: string }>({});
  const [ocupado, setOcupado] = useState(false);

  async function completo(motivo: "mostrar" | "copiar", campo: Campo) {
    setOcupado(true);
    const r = await aoRevelar(motivo, campo);
    setOcupado(false);
    return (campo === "pix" ? r?.chavePix : r?.dadosBancarios) ?? undefined;
  }
  async function mostrar(campo: Campo) {
    if (mostrados[campo]) { setMostrados((m) => ({ ...m, [campo]: undefined })); return; }
    const valor = await completo("mostrar", campo);
    if (valor) setMostrados((m) => ({ ...m, [campo]: valor }));
  }
  async function copiar(campo: Campo, rotulo: string) {
    const valor = await completo("copiar", campo);
    if (valor) aoCopiar(valor, rotulo);
  }

  const linhas: { campo: Campo; rotulo: string; nome: string; mascarado: string | null; icone: LucideIcon }[] = [
    { campo: "pix", rotulo: "Chave PIX", nome: "Chave PIX", mascarado: f.chavePixMascarada, icone: Zap },
    { campo: "banco", rotulo: "Banco, agência e conta", nome: "Dados bancários", mascarado: f.dadosBancariosMascarados, icone: CreditCard },
  ];

  return <>
    <section className={`${estilos.cartao} ${estilos.formas}`} aria-label="Formas aceitas">
      <h3>Formas aceitas</h3>
      {f.formasDePagamento.length ? <ul>
        {f.formasDePagamento.map((forma) => {
          const Icone = ICONE_DA_FORMA[forma];
          return <li key={forma}><Icone size={14} {...ICONE} />{rotulosDaFormaDePagamento[forma]}</li>;
        })}
      </ul> : <p className={estilos.ausente}>Não informadas</p>}
    </section>

    {linhas.map((l) => {
      const completoVisivel = mostrados[l.campo];
      return <section key={l.campo} className={`${estilos.cartao} ${estilos.segredo}`} data-aberto={completoVisivel ? "true" : undefined} aria-label={l.rotulo}>
        <span className={estilos.segredoIcone} aria-hidden="true"><l.icone size={19} {...ICONE} /></span>
        <div>
          <p className={estilos.apoio}>{l.rotulo}</p>
          {l.mascarado ? <strong>{completoVisivel ?? l.mascarado}</strong> : <span className={estilos.ausente}>Não informado</span>}
        </div>
        {l.mascarado ? <div className={estilos.segredoBotoes}>
          <button type="button" aria-pressed={Boolean(completoVisivel)} disabled={ocupado} aria-label={`${completoVisivel ? "Ocultar" : "Mostrar"} ${l.nome}`} onClick={() => void mostrar(l.campo)}>
            {completoVisivel ? <EyeOff size={16} {...ICONE} /> : <Eye size={16} {...ICONE} />}{completoVisivel ? "Ocultar" : "Mostrar"}
          </button>
          <button type="button" disabled={ocupado} aria-label={`Copiar ${l.nome}`} onClick={() => void copiar(l.campo, l.nome)}><ClipboardList size={16} {...ICONE} />Copiar</button>
        </div> : null}
      </section>;
    })}

    <p className={estilos.registro}><ShieldCheck size={15} {...ICONE} /><span>Mostrar e copiar ficam registrados<span className={estilos.registroLongo}>, com o nome de quem viu e a hora</span>.</span></p>
  </>;
}

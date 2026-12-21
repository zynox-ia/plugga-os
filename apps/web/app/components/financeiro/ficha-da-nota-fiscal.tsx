"use client";

import type { ItemDoHistoricoDaNota } from "@plugga/shared";
import { Ban, Download, FileCode2, FileText, History, Link2, Paperclip } from "lucide-react";
import { useEffect, useState } from "react";

import { tamanhoDoArquivo, valorEmReais } from "../../lib/compras";
import { formatadorNoFuso } from "../../lib/fuso";
import { avisoDoValor, ROTULO_DA_EMPRESA_NA_NOTA, ROTULO_DO_MODELO, ROTULO_DO_TIPO_DA_NOTA, type NotaFiscal } from "../../lib/notas-fiscais";
import { enderecoDoArquivoDaNota, obterNota } from "../../lib/notas-fiscais-api";
import { EmpresaComPonto } from "../suprimentos/empresa";
import { Button, Dialog, Heading } from "../ui";
import styles from "./notas-fiscais.module.css";

const diaLegivel = (dia: string) => dia.split("-").reverse().join("/");

const ROTULO_DO_EVENTO: Record<ItemDoHistoricoDaNota["tipo"], string> = {
  registrada: "Nota registrada", corrigida: "Nota corrigida", arquivo_substituido: "Arquivo trocado", vinculada: "Lançamento vinculado",
  desvinculada: "Lançamento desvinculado", cancelada: "Nota cancelada", excluida: "Nota excluída",
};
const ROTULO_DO_CAMPO: Record<string, string> = {
  modelo: "Modelo", numero: "Número", serie: "Série", chaveDeAcesso: "Chave de acesso", emitidaEm: "Emissão", valor: "Valor", contraparte: "Cliente ou fornecedor", lancamento: "Lançamento", arquivo: "Arquivo",
};
/** O valor do histórico como a pessoa lê: dia em dd/mm/aaaa, dinheiro em reais, vazio como "—". */
const valorDoHistorico = (campo: string, texto: string | null): string => {
  if (texto === null || texto === "") return "—";
  if (campo === "emitidaEm" && /^\d{4}-\d{2}-\d{2}$/.test(texto)) return diaLegivel(texto);
  if (campo === "valor") return valorEmReais(texto) ?? texto;
  return texto;
};
const quandoEPorQuem = (item: ItemDoHistoricoDaNota) => {
  const dia = formatadorNoFuso("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(item.em));
  return `${dia.replace(",", " às")} · ${item.por?.nome ?? "alguém da equipe"}`;
};

/** A nota aberta, só para leitura: os dados, o lançamento que ela acompanha, o arquivo (que se baixa) e o histórico. */
export function FichaDaNotaFiscal({ nota, aoFechar }: { nota: NotaFiscal; aoFechar: () => void }) {
  const rotulos = ROTULO_DO_TIPO_DA_NOTA[nota.tipo];
  const empresa = ROTULO_DA_EMPRESA_NA_NOTA[nota.empresa];
  const descricao = nota.tipo === "entrada" ? `Nota de entrada · emitida pela ${empresa} para ${nota.contraparte.nome}` : `Nota de saída · emitida por ${nota.contraparte.nome} para a ${empresa}`;
  const valorDiferente = avisoDoValor(nota.valor, nota.lancamento);
  // O histórico vem da API ao abrir a ficha: a lista já traz tudo o mais.
  const [historico, setHistorico] = useState<ItemDoHistoricoDaNota[] | "carregando" | "erro">("carregando");
  useEffect(() => {
    const aborto = new AbortController();
    setHistorico("carregando");
    void obterNota(nota.id, aborto.signal).then((r) => { if (!aborto.signal.aborted) setHistorico(r.ok ? r.dados.historico : "erro"); });
    return () => aborto.abort();
  }, [nota.id]);
  return <Dialog title={`Nota fiscal nº ${nota.numero}`} description={descricao} icon={<FileText size={20} />} onClose={aoFechar} semRodape>
    <div className="ui-dialog-form">
      {nota.cancelada ? <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<Ban />}>Nota cancelada</Heading></div>
        <p className={styles.semVinculo}>Cancelada em {diaLegivel(nota.cancelada.em)} por {nota.cancelada.por}. <strong>Motivo:</strong> {nota.cancelada.motivo}</p>
      </section> : null}
      <section className="ui-dialog-section">
        <dl className={styles.dados}>
          <div><dt>Valor</dt><dd className={styles.valorGrande}>{valorEmReais(nota.valor)}</dd></div>
          <div><dt>Emissão</dt><dd>{diaLegivel(nota.emitidaEm)}</dd></div>
          <div><dt>{rotulos.contraparte}</dt><dd>{nota.contraparte.nome}</dd></div>
          <div><dt>Empresa</dt><dd><EmpresaComPonto empresa={nota.empresa} /></dd></div>
          <div><dt>Modelo</dt><dd>{ROTULO_DO_MODELO[nota.modelo]}{nota.serie !== null ? ` · série ${nota.serie}` : ""}</dd></div>
          {nota.chaveDeAcesso ? <div className={styles.dadoLargo}><dt>Chave de acesso</dt><dd>{nota.chaveDeAcesso}</dd></div> : null}
          <div className={styles.dadoLargo}><dt>Registro</dt><dd>Registrada por {nota.registradaPor} em {diaLegivel(nota.registradaEm)}</dd></div>
        </dl>
      </section>

      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<Link2 />}>Lançamento vinculado</Heading></div>
        {nota.lancamento ? <div className={styles.cartao}>
          <span className={styles.cartaoIcone} aria-hidden="true"><Link2 size={16} /></span>
          <div className={styles.cartaoTexto}>
            <strong>{nota.lancamento.codigo} · {nota.lancamento.descricao}</strong>
            <small>{valorEmReais(nota.lancamento.valor)} · vence em {diaLegivel(nota.lancamento.vencimento)} · {nota.lancamento.situacao}</small>
          </div>
        </div> : <p className={styles.semVinculo}>
          Sem lançamento vinculado. {nota.tipo === "entrada" ? "Vincule a cobrança do cliente" : "Vincule a conta a pagar do fornecedor"} quando ela existir, para a nota aparecer na ficha do lançamento.
        </p>}
        {valorDiferente ? <p className={styles.alertaValor} role="status">O valor da nota difere do lançamento ({valorEmReais(nota.lancamento!.valor)}).</p> : null}
      </section>

      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<Paperclip />}>Arquivo</Heading></div>
        {nota.arquivo ? <div className={styles.cartao}>
          <span className={styles.cartaoIcone} aria-hidden="true">{nota.arquivo.formato === "xml" ? <FileCode2 size={16} /> : <FileText size={16} />}</span>
          <div className={styles.cartaoTexto}>
            <strong>{nota.arquivo.nome}</strong>
            <small>{nota.arquivo.formato === "xml" ? "XML da nota" : "PDF (DANFE)"} · {tamanhoDoArquivo(nota.arquivo.tamanho)}</small>
          </div>
          <Button variant="secondary" size="sm" icon={<Download size={14} />} aria-label={`Baixar ${nota.arquivo.nome}`} onClick={() => window.open(enderecoDoArquivoDaNota(nota.id), "_blank", "noopener")}>Baixar</Button>
        </div> : <p className={styles.semVinculo}>Nenhum arquivo anexado. O PDF ou o XML pode ser anexado depois.</p>}
      </section>

      <section className="ui-dialog-section" aria-live="polite">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<History />}>Histórico</Heading></div>
        {historico === "carregando" ? <p className={styles.semVinculo} role="status">Carregando o histórico…</p>
          : historico === "erro" ? <p className={styles.semVinculo} role="alert">Não foi possível carregar o histórico desta nota.</p>
            : <ol className={styles.historico}>{historico.map((item) => <li key={item.id} className={styles.historicoItem}>
              <strong>{ROTULO_DO_EVENTO[item.tipo]}</strong>
              <small>{quandoEPorQuem(item)}</small>
              {Object.entries(item.campos).map(([campo, { de, para }]) => <p key={campo} className={styles.historicoMudanca}>
                {ROTULO_DO_CAMPO[campo] ?? campo}: {valorDoHistorico(campo, de)} → {valorDoHistorico(campo, para)}
              </p>)}
              {item.texto ? <small>Motivo: {item.texto}</small> : null}
              {item.avisos.map((aviso) => <p key={aviso} className={styles.historicoAviso}>{aviso}</p>)}
            </li>)}</ol>}
      </section>
    </div>
  </Dialog>;
}

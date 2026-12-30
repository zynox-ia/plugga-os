"use client";

import { rotulosDaEtapaDeCompra, type PedidoDeCompra } from "@plugga/shared";
import { ArrowRight, Ban, CheckCircle2, Clock, FilePlus2, Paperclip, PlayCircle, Trophy, Truck, Undo2, UserRound, Wallet, Warehouse, type LucideIcon } from "lucide-react";

import { horaDaPessoa } from "../../lib/fuso";
import { COR_DA_ETAPA, diaCurto } from "../../lib/compras";
import { atividadesDoPedido, atividadesPorDia, diaDoIso, diasUteisEntre, type IconeDaAtividade } from "../../lib/ficha-do-pedido";
import historico from "../pipelines/historico-do-lead.module.css";
import styles from "./ficha-do-pedido.module.css";

const ICONE: Record<IconeDaAtividade, LucideIcon> = {
  criado: FilePlus2, etapa: PlayCircle, decisao: Warehouse, cotacao: Paperclip, vencedora: Trophy,
  aprovado: CheckCircle2, pagamento: Wallet, recebido: Truck, cancelado: Ban, revisao: Undo2,
};

const iniciais = (nome: string) => nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

function SituacaoDaPassagem({ passagem, hoje }: { passagem: PedidoDeCompra["passagens"][number]; hoje: string }) {
  if (passagem.saiuEm) {
    if (passagem.cumpriuPrazo) return <span className={`${styles.selo} ${styles.seloOk}`}><CheckCircle2 size={11} aria-hidden="true" />Cumpriu</span>;
    return <span className={`${styles.selo} ${styles.seloPerigo}`}><Clock size={11} aria-hidden="true" />Estourou {Math.max(1, diasUteisEntre(diaDoIso(passagem.prazoEm), diaDoIso(passagem.saiuEm)))}d</span>;
  }
  if (passagem.situacaoDoPrazo === "vencido") return <span className={`${styles.selo} ${styles.seloPerigo}`}><Clock size={11} aria-hidden="true" />Vencida há {Math.max(1, diasUteisEntre(diaDoIso(passagem.prazoEm), hoje))}d</span>;
  if (passagem.situacaoDoPrazo === "vence_hoje") return <span className={`${styles.selo} ${styles.seloAlerta}`}><Clock size={11} aria-hidden="true" />Vence hoje</span>;
  return <span className={`${styles.selo} ${styles.seloInfo}`}><Clock size={11} aria-hidden="true" />Em andamento</span>;
}

/** Passagens por etapa (entrada, prazo em dias úteis, saída) e a atividade do pedido, com quem fez e quando. */
export function LinhaDoTempoDoPedido({ pedido, hoje }: { pedido: PedidoDeCompra; hoje: string }) {
  const dias = atividadesPorDia(atividadesDoPedido(pedido), hoje);
  return <div className={styles.secao}>
    <section className={styles.painelDoHistorico} aria-labelledby="historico-passagens">
      <h3 id="historico-passagens">Passagens por etapa</h3>
      {pedido.passagens.length === 0 ? <p className={styles.historicoVazio}>Nenhuma passagem registrada.</p> :
        <ol className={styles.passagens} role="list">
          {pedido.passagens.map((passagem) => {
            const entrada = diaDoIso(passagem.entrouEm);
            const fim = passagem.saiuEm ? diaDoIso(passagem.saiuEm) : hoje;
            return <li key={`${passagem.etapa}-${passagem.entrouEm}`} className={styles.passagem}>
              <div className={styles.passagemTopo}>
                <div>
                  <h4><span className={styles.ponto} style={{ background: COR_DA_ETAPA[passagem.etapa] }} aria-hidden="true" />{rotulosDaEtapaDeCompra[passagem.etapa]}</h4>
                  {passagem.responsavel ? <p>{passagem.responsavel.nome}</p> : null}
                </div>
                <SituacaoDaPassagem passagem={passagem} hoje={hoje} />
              </div>
              <dl className={styles.passagemDatas}>
                <div><dt>Entrada</dt><dd>{diaCurto(entrada)}</dd></div>
                <div><dt>Prazo</dt><dd>{diaCurto(diaDoIso(passagem.prazoEm))} <small>({passagem.prazoDiasUteis}d úteis)</small></dd></div>
                <div><dt>Saída</dt><dd>{passagem.saiuEm ? diaCurto(fim) : "—"}</dd></div>
                <div><dt>Duração</dt><dd>{Math.max(0, diasUteisEntre(entrada, fim))}d</dd></div>
              </dl>
            </li>;
          })}
        </ol>}
    </section>

    <section className={styles.painelDoHistorico} aria-label="Atividade do pedido">
      <h3>Atividade</h3>
      <div className={`${historico.historico} ${styles.atividade}`}>
        {dias.length === 0 ? <p className={styles.historicoVazio}>Nenhuma atividade registrada.</p> : null}
        {dias.map((grupo) => <section key={grupo.dia} className={historico.historicoDia} aria-label={grupo.rotulo}>
          <h3 className={historico.historicoData}>{grupo.rotulo}</h3>
          <ol className={historico.historicoLista}>
            {grupo.itens.map((a) => {
              const Icone = ICONE[a.icone];
              return <li key={a.chave} className={historico.historicoEvento}>
                <span className={historico.historicoIcone} aria-hidden="true"><Icone size={16} /></span>
                <time className={historico.historicoHora} dateTime={a.em}>{horaDaPessoa(a.em)}</time>
                <div className={historico.historicoConteudo}>
                  <div className={historico.historicoLinha}>
                    <span className={historico.historicoAvatar} aria-hidden="true">{a.quem ? iniciais(a.quem) : <UserRound size={13} />}</span>
                    <p>{a.quem ? <><strong>{a.quem}</strong> {a.texto}</> : a.texto}</p>
                  </div>
                  {a.de && a.para ? <div className={`${historico.historicoDetalhe} ${historico.historicoMudanca} ${styles.historicoComMudanca}`}><span className={historico.historicoEtapa}>{rotulosDaEtapaDeCompra[a.de]}</span><ArrowRight size={14} aria-label="para" /><span className={historico.historicoEtapa}>{rotulosDaEtapaDeCompra[a.para]}</span></div> : null}
                  {a.arquivo ? <div className={historico.historicoDetalhe}><span className={historico.historicoArquivo}><Paperclip size={14} aria-hidden="true" />{a.arquivo}</span></div> : null}
                  {a.nota ? <div className={`${historico.historicoDetalhe} ${historico.historicoAnotacao}`}>{a.nota}</div> : null}
                </div>
              </li>;
            })}
          </ol>
        </section>)}
      </div>
    </section>
  </div>;
}

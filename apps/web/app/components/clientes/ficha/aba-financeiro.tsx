"use client";

import { Banknote, Calendar, Download, Eye, FileText, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { valorEmReais } from "../../../lib/compras";
import { acoesDasCobrancas } from "../../../lib/negocios";
import { useSessionUser } from "../../../lib/use-session-user";
import { valorDaLinha } from "../../../lib/lancamentos-tela";
import { AcoesDoFinanceiro, type JanelaDoFinanceiro } from "./financeiro-acoes";
import { ExcluirCobrancaPopup } from "./financeiro-excluir-popup";
import { DetalhesDaCobrancaModal } from "./financeiro-detalhes-modal";
import { SeloDaSituacao } from "./financeiro-selo";
import {
  ROTULO_DA_FORMA,
  arquivoParaBaixar,
  carregarCobrancas,
  diaLegivel,
  enderecoDoAnexo,
  percentual,
  reais,
  resumirCobrancas,
  situacaoDaCobranca,
  textoDoPrazo,
  type Cobranca,
  type ResultadoDasCobrancas,
} from "./financeiro-dados";
import estilos from "./financeiro.module.css";
import type { PropsDaAba } from "./tipos";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/** CRM / 05F · Financeiro (Figma 230:76386 desktop, 230:76713 mobile). */
export function AbaFinanceiro({ cliente, definirAcaoDoCabecalho }: PropsDaAba) {
  const [resultado, setResultado] = useState<ResultadoDasCobrancas | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [aberta, setAberta] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<Cobranca | null>(null);
  const [janela, setJanela] = useState<JanelaDoFinanceiro | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const semAcesso = resultado?.tipo === "sem_acesso";
  const { usuario } = useSessionUser();
  const pode = acoesDasCobrancas(usuario?.acesso);

  useEffect(() => {
    if (semAcesso || !pode.criar) return;
    definirAcaoDoCabecalho({ rotulo: "Nova cobrança", icone: Plus, aoClicar: () => { setAviso(null); setJanela({ tipo: "nova" }); } });
    return () => definirAcaoDoCabecalho(null);
  }, [definirAcaoDoCabecalho, semAcesso, pode.criar]);

  useEffect(() => {
    const controle = new AbortController();
    setResultado(null);
    void carregarCobrancas(cliente, controle.signal).then((lido) => { if (!controle.signal.aborted) setResultado(lido); });
    return () => controle.abort();
  }, [cliente, tentativa]);

  const cobrancas = useMemo(() => (resultado?.tipo === "ok" ? resultado.cobrancas : []), [resultado]);
  const totais = resultado?.tipo === "ok" ? resultado.totais : null;
  const resumo = useMemo(() => resumirCobrancas(cobrancas.map((c) => c.resumo), totais), [cobrancas, totais]);
  const total = resumo.recebido + (resumo.emAberto ?? 0) + (resumo.vencido ?? 0);
  const selecionada = cobrancas.find((c) => c.resumo.id === aberta) ?? null;
  const fecharDetalhes = useCallback(() => setAberta(null), []);
  const fecharJanela = useCallback(() => setJanela(null), []);
  const recarregar = useCallback((abrir?: string) => { setJanela(null); setAviso(null); setAberta(abrir ?? null); setTentativa((n) => n + 1); }, []);
  const falhar = useCallback((mensagem: string) => { setJanela(null); setAviso(mensagem); }, []);
  const avisoNaTela = aviso ? <p className={estilos.aviso} role="alert">{aviso}</p> : null;
  const dialogos = janela ? <AcoesDoFinanceiro janela={janela} cliente={cliente} aoFechar={fecharJanela} aoMudar={recarregar} aoFalhar={falhar} /> : null;

  if (!resultado) return <div className={estilos.aba} role="status" aria-label="Carregando cobranças"><div className={estilos.esqueleto} /><div className={estilos.esqueleto} data-alto /></div>;
  if (resultado.tipo === "sem_acesso") return <Vazio titulo="Financeiro indisponível" texto="Seu perfil não tem acesso às cobranças do Financeiro." />;
  if (resultado.tipo === "erro") {
    return <Vazio titulo="Não foi possível carregar" texto={resultado.mensagem}>
      <button type="button" className={estilos.tentar} onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button>
    </Vazio>;
  }
  if (cobrancas.length === 0) return <Vazio titulo="Nenhuma cobrança" texto="As cobranças deste cliente aparecem aqui.">{avisoNaTela}{dialogos}</Vazio>;

  // "A faturar" não tem dado na API: a faixa fica como no Figma, com "—".
  const faixas: { chave: string; rotulo: string; valor: number | null }[] = [
    { chave: "recebido", rotulo: "Recebido", valor: resumo.recebido },
    { chave: "aberto", rotulo: "Em aberto", valor: resumo.emAberto },
    { chave: "vencido", rotulo: "Vencido", valor: resumo.vencido },
    { chave: "faturar", rotulo: "A faturar", valor: null },
  ];

  return (
    <div className={estilos.aba}>
      {avisoNaTela}
      <section className={estilos.recebido} aria-label="Resumo financeiro">
        <div className={estilos.resumo}>
          <div className={estilos.tituloDoResumo}>
            <span className={estilos.iconeQuadrado} aria-hidden="true"><Banknote size={16} {...ICONE} /></span>
            <h3>Recebido</h3>
          </div>
          <p className={estilos.valorGrande}>{reais(resumo.recebido, true)}</p>
          <p className={estilos.info}><FileText size={14} {...ICONE} />de — contratados</p>
        </div>
        <div className={estilos.composicao}>
          <div className={estilos.composicaoTopo}>
            <h3>Situação dos valores</h3>
            {resumo.proximoVencimento ? <p className={`${estilos.info} ${estilos.infoDesktop}`}><Calendar size={14} {...ICONE} />Próx. vencimento {diaLegivel(resumo.proximoVencimento)}</p> : null}
          </div>
          <div className={estilos.barra} role="img" aria-label={faixas.map((f) => `${f.rotulo} ${percentual(f.valor, total)}`).join(", ")}>
            {faixas.filter((f) => (f.valor ?? 0) > 0).map((f) => <span key={f.chave} data-faixa={f.chave} style={{ flexGrow: f.valor ?? 0 }} />)}
          </div>
          <ul className={estilos.legenda}>
            {faixas.map((f) => <li key={f.chave} data-faixa={f.chave}>
              <span className={estilos.rotuloDaLegenda}><i aria-hidden="true" />{f.rotulo}</span>
              <strong data-percentual={percentual(f.valor, total)}>{reais(f.valor)}</strong>
              <span className={estilos.percentual}>{percentual(f.valor, total)}</span>
            </li>)}
          </ul>
          {resumo.proximoVencimento ? <p className={`${estilos.info} ${estilos.infoMobile}`}><Calendar size={14} {...ICONE} />Próx. vencimento {diaLegivel(resumo.proximoVencimento)}</p> : null}
        </div>
      </section>

      <section className={estilos.cobrancas} aria-labelledby="titulo-das-cobrancas">
        <h3 id="titulo-das-cobrancas" className={estilos.tituloDaLista}>Cobranças</h3>
        <div className={estilos.tabela}>
          <div className={estilos.cabecalhoDaTabela} aria-hidden="true">
            <span>Cobrança</span><span>Vencimento</span><span>Forma</span><span>Valor</span><span>Situação</span><span />
          </div>
          <ul className={estilos.linhas}>
            {cobrancas.map((cobranca) => {
              const { resumo: c, detalhe } = cobranca;
              const situacao = situacaoDaCobranca(c);
              const prazo = textoDoPrazo(c);
              const formaDaApi = c.forma ?? detalhe?.forma;
              const forma = formaDaApi ? ROTULO_DA_FORMA[formaDaApi] : null;
              const arquivo = arquivoParaBaixar(detalhe);
              return <li key={c.id} className={estilos.linha} data-situacao={situacao}>
                <div className={estilos.cobranca}>
                  <span className={estilos.iconeQuadrado} aria-hidden="true"><Banknote size={16} {...ICONE} /></span>
                  <div className={estilos.textoDaCobranca}>
                    <button type="button" className={estilos.abrir} onClick={() => setAberta(c.id)}>{c.descricao}</button>
                    <span className={estilos.codigo}>{c.codigo}<span className={estilos.somenteMobile}>{forma ? ` · ${forma}` : ""}</span></span>
                    <span className={`${estilos.dataMobile} ${situacao === "vencida" ? estilos.atrasada : ""}`}>{diaLegivel(c.vencimento)}{prazo && situacao !== "paga" ? ` · ${prazo}` : ""}</span>
                  </div>
                </div>
                <div className={estilos.vencimento}>
                  <span>{diaLegivel(c.vencimento)}</span>
                  {prazo ? <span className={situacao === "vencida" ? estilos.atrasada : undefined}>{prazo}</span> : null}
                </div>
                <span className={estilos.forma}>{forma ?? "—"}</span>
                <div className={estilos.valorEselo}>
                  <span className={`${estilos.valor} ${situacao === "vencida" ? estilos.atrasada : ""}`}>{valorEmReais(valorDaLinha(c))}</span>
                  <SeloDaSituacao situacao={situacao} />
                </div>
                <div className={estilos.acoes}>
                  <button type="button" className={estilos.acao} aria-label={`Ver detalhes de ${c.descricao}`} onClick={() => setAberta(c.id)}><Eye size={16} {...ICONE} /></button>
                  {arquivo
                    ? <a className={estilos.acao} href={enderecoDoAnexo(arquivo)} download={arquivo.nome} aria-label={`Baixar ${arquivo.nome} de ${c.descricao}`}><Download size={16} {...ICONE} /></a>
                    : <button type="button" className={estilos.acao} aria-label={`Baixar arquivo de ${c.descricao}`} aria-disabled="true" title="Nenhum arquivo anexado"><Download size={16} {...ICONE} /></button>}
                  {pode.editar ? <button type="button" className={`${estilos.acao} ${estilos.excluir}`} aria-label={`Excluir ${c.descricao}`} onClick={() => setExcluindo(cobranca)}><Trash2 size={16} {...ICONE} /></button> : null}
                </div>
              </li>;
            })}
          </ul>
        </div>
      </section>

      {selecionada ? <DetalhesDaCobrancaModal cobranca={selecionada} podeAlterar={pode.editar}
        aoReceber={(lancamento) => { setAberta(null); setAviso(null); setJanela({ tipo: "receber", lancamento }); }}
        aoExcluir={() => { setExcluindo(selecionada); setAberta(null); }} aoFechar={fecharDetalhes} /> : null}
      {excluindo ? <ExcluirCobrancaPopup cobranca={excluindo} aoVoltar={() => setExcluindo(null)}
        aoExcluida={() => { setExcluindo(null); recarregar(); }} /> : null}
      {dialogos}
    </div>
  );
}

function Vazio({ titulo, texto, children }: { titulo: string; texto: string; children?: React.ReactNode }) {
  return <div className={estilos.aba}><div className={estilos.vazio}>
    <span className={estilos.iconeQuadrado} data-grande aria-hidden="true"><Banknote size={22} {...ICONE} /></span>
    <h3>{titulo}</h3>
    <p>{texto}</p>
    {children}
  </div></div>;
}

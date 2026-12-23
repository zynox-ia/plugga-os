"use client";

import type { ClientSelectionResponse, ConvertLeadResponse, Deal, DealTransitionOrigin, Pipeline } from "@plugga/shared";
import { alcancaTela } from "@plugga/shared";
import { ArrowRight, Building2, Check, FileText, Mail, Search, Trophy, UserPlus, UserRound, Users, Zap, ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";

import { bloqueioDoGanho, clientesDoMesmoDocumento, detalheDoCandidato } from "../../lib/achados-do-pipeline";
import { buscarClientesParaNegocio, documentoFormatado, enviar } from "../../lib/clientes";
import { converterLead } from "../../lib/conversao-lead";
import { formatarBRL, formatarNumero } from "../../lib/format";
import { negocioConvertido } from "../../lib/negocios";
import { lerSituacaoSolar, processoSolarAtivo } from "../../lib/processo-solar";
import { listarProjetosSolaresDoLead } from "../../lib/projetos-solares-lead";
import { carregarPropostas } from "../../lib/propostas-lead";
import { useSessionUser } from "../../lib/use-session-user";
import { CampoSolar } from "./campos-solar";
import { CartaoDeValorSolar, ConfeteSolar, ErroSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";
import estilos from "./ganho-solar.module.css";

type Props = { pipeline: Pipeline; negocio: Deal; origem?: DealTransitionOrigin; aoConcluir: (negocio: Deal) => void; aoFechar: () => void };
type Etapa = "resumo" | "converter" | "vincular" | "sucesso";
type Candidato = Pick<ClientSelectionResponse["items"][number], "id" | "name" | "city"> & Partial<Pick<ClientSelectionResponse["items"][number], "primaryContactName" | "documentDisplay">> & { matchedOn?: readonly string[] };

/**
 * Marcar como ganho, em qualquer pipeline — Figma 245:118853, 245:119010, 245:119157 e 245:119290 (desktop; mobile nos
 * frames irmãos). O que é só do processo Solar (potência em kWp) aparece só nele; fora dele, registrar o cliente é opcional.
 */
export function GanhoSolar({ pipeline, negocio, origem = "quadro", aoConcluir, aoFechar }: Props) {
  const { usuario } = useSessionUser();
  const podeVerClientes = alcancaTela(usuario?.acesso, "crm.clientes");
  const jaConvertido = negocioConvertido(negocio);
  const [etapa, setEtapa] = useState<Etapa>("resumo");
  const [escolha, setEscolha] = useState<"criar" | "vincular" | "nenhum">("criar");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ lead: Deal; client: { id: string; name: string } | null } | null>(null);
  const [termo, setTermo] = useState("");
  const [candidatos, setCandidatos] = useState<Candidato[] | null>(null);
  const [cliente, setCliente] = useState<Candidato | null>(null);
  const [potencia, setPotencia] = useState<string | null>(null);
  const [proposta, setProposta] = useState<string | null>(null);
  // Dono do documento, devolvido quando "Criar cliente" é recusado: já aparece listado em "Vincular".
  const [doDocumento, setDoDocumento] = useState<Candidato[]>([]);
  const [bloqueio, setBloqueio] = useState<string | null>(null);
  const rotuloGanho = pipeline.wonLabel.toLowerCase();
  const solar = processoSolarAtivo(pipeline);
  const semCliente = !jaConvertido && escolha === "nenhum";

  useEffect(() => {
    const controle = new AbortController();
    if (solar) listarProjetosSolaresDoLead(negocio.id, controle.signal).then((projetos) => {
      const kwp = projetos.map((projeto) => Number(projeto.estimatedPowerKwp)).filter((valor) => Number.isFinite(valor) && valor > 0);
      if (!controle.signal.aborted && kwp.length) setPotencia(`${formatarNumero(kwp.reduce((soma, valor) => soma + valor, 0))} kWp`);
    }).catch(() => undefined);
    carregarPropostas(negocio.id, controle.signal).then((lista) => {
      const vigente = lista.filter((item) => item.status === "generated").sort((a, b) => b.number - a.number || (b.version ?? 0) - (a.version ?? 0))[0];
      if (!controle.signal.aborted && vigente) setProposta(`Proposta ${vigente.code}${vigente.version ? ` · v${vigente.version}` : ""}`);
    }).catch(() => undefined);
    return () => controle.abort();
  }, [negocio.id, solar]);

  useEffect(() => {
    if (!solar) return;
    const controle = new AbortController();
    // Sem a resposta, o fluxo segue: a API recusa de qualquer forma.
    lerSituacaoSolar(negocio.id, controle.signal).then((situacao) => {
      if (!controle.signal.aborted) setBloqueio(bloqueioDoGanho(situacao.pendencies));
    }).catch(() => undefined);
    return () => controle.abort();
  }, [negocio.id, solar]);

  useEffect(() => {
    const busca = termo.trim();
    if (etapa !== "vincular" || busca.length < 2) { setCandidatos(null); return; }
    let vivo = true;
    const espera = setTimeout(() => { void buscarClientesParaNegocio(busca, usuario?.acesso).then((itens) => { if (vivo) setCandidatos(itens); }); }, 250);
    return () => { vivo = false; clearTimeout(espera); };
  }, [termo, etapa, usuario?.acesso]);

  const detalhes = [
    ...(potencia ? [{ icone: Zap, texto: potencia }] : []),
    ...(proposta ? [{ icone: FileText, texto: proposta }] : []),
  ];
  const valor = negocio.value ? formatarBRL(negocio.value) : "Sem valor";
  const cartao = <CartaoDeValorSolar rotulo="Valor do negócio" valor={valor} detalhes={detalhes} />;
  const cartaoDoSucesso = <CartaoDeValorSolar rotulo="Valor do negócio" valor={valor} detalhes={potencia ? [{ icone: Zap, texto: potencia }] : []} />;

  function terminar() { aoConcluir(resultado?.lead ?? negocio); }

  async function converter(destino: string | undefined) {
    setEnviando(true); setErro(null);
    const resposta = await converterLead(negocio, destino, podeVerClientes, origem);
    setEnviando(false);
    if (!resposta.ok) {
      setErro(resposta.erro.mensagem);
      const donos = destino ? clientesDoMesmoDocumento(resposta.erro) : [];
      if (donos.length) { setDoDocumento(donos.map((dono) => ({ ...dono, documentDisplay: documentoFormatado(dono.personType, negocio.lead.document) }))); setTermo(""); setCliente(null); setEtapa("vincular"); }
      return;
    }
    const dados: ConvertLeadResponse = resposta.dados;
    setResultado({ lead: dados.lead, client: dados.client });
    setEtapa("sucesso");
  }

  async function ganharSemConverter() {
    setEnviando(true); setErro(null);
    const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/ganho`, "POST", { convertToClient: false, version: negocio.version, origin: origem });
    setEnviando(false);
    if (!resposta.ok) { setErro(resposta.erro.mensagem); return; }
    setResultado({ lead: resposta.dados, client: resposta.dados.client });
    setEtapa("sucesso");
  }

  if (etapa === "sucesso" && resultado) {
    const clienteDoGanho = resultado.client ?? resultado.lead.client;
    return (
      <ModalSolar titulo="Negócio ganho" descricao={clienteDoGanho ? `${negocio.lead.name} agora é cliente.\nTudo está disponível na ficha.` : "O ganho foi registrado."} icone={Trophy} aoFechar={terminar}
        secundario="branco" rotuloSecundario="Fechar" aoSecundario={terminar} semAcaoPrincipal={!clienteDoGanho || !podeVerClientes}
        rotuloDaAcao="Abrir cliente" iconeDaAcao={ArrowUpRight} linkDaAcao={clienteDoGanho ? `/clientes?cliente=${clienteDoGanho.id}` : undefined} aoConfirmar={terminar}>
        <ConfeteSolar />
        {cartaoDoSucesso}
      </ModalSolar>
    );
  }

  if (etapa === "converter") {
    return (
      <ModalSolar titulo="Converter em cliente" descricao={"Os dados do lead viram a ficha\ndo novo cliente."} icone={UserPlus} aoFechar={aoFechar}
        rotuloDaAcao={enviando ? "Confirmando…" : `Confirmar ${rotuloGanho}`} iconeDaAcao={Check} aoConfirmar={() => void converter(podeVerClientes ? "novo" : undefined)} ocupado={enviando}>
        {erro ? <ErroSolar>{erro}</ErroSolar> : null}
        <div className={estilos.par}>
          <CampoSolar rotulo={negocio.lead.personType === "pj" ? "Razão social" : "Nome"} icone={Building2} valor={negocio.lead.legalName || negocio.lead.name} somenteLeitura quebraLinha />
          {negocio.contact?.name ? <CampoSolar rotulo="Contato" icone={UserRound} valor={negocio.contact.name} somenteLeitura /> : null}
        </div>
        {negocio.lead.email ? <CampoSolar rotulo="E-mail" icone={Mail} valor={negocio.lead.email} somenteLeitura /> : null}
        <CampoSolar rotulo="Responsável" icone={UserRound} valor={negocio.owner.name} somenteLeitura />
        <ListaSolar><LinhaSolar titulo="Documentos e proposta" detalhe="Vincular à ficha do cliente" /></ListaSolar>
      </ModalSolar>
    );
  }

  if (etapa === "vincular") {
    const listados = termo.trim().length < 2 ? (doDocumento.length ? doDocumento : null) : candidatos;
    return (
      <ModalSolar titulo="Vincular cliente existente" descricao={"O negócio ficará vinculado\nà ficha selecionada."} icone={Users} aoFechar={aoFechar}
        rotuloDaAcao={enviando ? "Vinculando…" : "Confirmar vínculo"} iconeDaAcao={Check} acaoDesabilitada={!cliente} aoConfirmar={() => cliente && void converter(cliente.id)} ocupado={enviando}>
        {erro ? <ErroSolar>{erro}</ErroSolar> : null}
        <CampoSolar rotulo="Buscar cliente" icone={Search} valor={termo} aoAlterar={(texto) => { setTermo(texto); setCliente(null); }} autoFocus placeholder="Nome, CNPJ/CPF ou contato" />
        {listados !== null ? (listados.length ? <ListaSolar escolha rotulo="Clientes encontrados">
          {listados.map((candidato) => <LinhaSolar key={candidato.id} titulo={candidato.name} detalhe={detalheDoCandidato(candidato)}
            marcada={cliente?.id === candidato.id} aoEscolher={() => setCliente(candidato)} selo={cliente?.id === candidato.id ? { texto: "Selecionado" } : undefined} />)}
        </ListaSolar> : <p className={estilos.vazio}>Nenhum cliente ativo encontrado.</p>) : null}
      </ModalSolar>
    );
  }

  const continuar = () => {
    if (jaConvertido || semCliente) { void ganharSemConverter(); return; }
    setErro(null); setEtapa(escolha === "criar" ? "converter" : "vincular");
  };
  return (
    <ModalSolar titulo={`Marcar como ${rotuloGanho}`} descricao={"Confira o negócio e escolha como\nregistrar o cliente."} icone={Trophy} aoFechar={aoFechar}
      rotuloDaAcao={jaConvertido || semCliente ? (enviando ? "Confirmando…" : `Confirmar ${rotuloGanho}`) : "Continuar"} iconeDaAcao={jaConvertido || semCliente ? Check : ArrowRight} aoConfirmar={continuar} ocupado={enviando} acaoDesabilitada={!!bloqueio}>
      {bloqueio || erro ? <ErroSolar>{bloqueio ?? erro}</ErroSolar> : null}
      {cartao}
      <ListaSolar rotulo="Registro do ganho">
        {jaConvertido
          ? <LinhaSolar titulo="Cliente" detalhe={negocio.client?.name ?? negocio.lead.name} selo={{ texto: "Vinculado" }} />
          : <div role="radiogroup" aria-label="Como registrar o cliente" className={estilos.opcoes}>
            <LinhaSolar titulo="Criar cliente" detalhe="Usar os dados do lead" marcada={escolha === "criar"} aoEscolher={() => setEscolha("criar")} selo={escolha === "criar" ? { texto: "Selecionado" } : { texto: "Escolher", tom: "neutro" }} />
            {podeVerClientes ? <LinhaSolar titulo="Vincular cliente" detalhe="Buscar na base existente" marcada={escolha === "vincular"} aoEscolher={() => setEscolha("vincular")} selo={escolha === "vincular" ? { texto: "Selecionado" } : { texto: "Escolher", tom: "neutro" }} /> : null}
            {solar ? null : <LinhaSolar titulo="Não criar cliente" detalhe="Registrar só o ganho" marcada={semCliente} aoEscolher={() => setEscolha("nenhum")} selo={semCliente ? { texto: "Selecionado" } : { texto: "Escolher", tom: "neutro" }} />}
          </div>}
      </ListaSolar>
    </ModalSolar>
  );
}

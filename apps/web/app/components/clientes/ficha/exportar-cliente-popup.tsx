"use client";

import { textoDoCsv, type ClientDetail } from "@plugga/shared";
import { Download, FileText } from "lucide-react";
import { useState } from "react";

import { documentoFormatado, enderecoEmUmaLinha, ROTULO_ORIGEM, ROTULO_PAPEL, ROTULO_TIPO, telefoneFormatado } from "../../../lib/clientes";
import { formatarData, formatarNumero } from "../../../lib/format";
import { ROTULO_INSTALACAO_SOLAR } from "../../../lib/projetos-solares-lead";
import { CampoDeSelecao } from "../base/modal-padrao";
import { PopupPadrao, type RegistroDoPopup } from "../base/popup-padrao";
import { useContratosDoCliente } from "./contratos-dados";
import { SITUACAO_DO_CONTRATO, vigenciaDoContrato } from "./contratos-situacao";
import { useDadosComerciais } from "./projetos-dados";

/** Formatos oferecidos. O Figma (330:319621) mostra "Excel (.xlsx)"; sem biblioteca de planilha no projeto, o arquivo é CSV (o Excel abre). */
const FORMATOS = [{ value: "csv", label: "CSV (.csv)" }] as const;

const plural = (n: number, singular: string, pluralDoTermo: string) => `${n} ${n === 1 ? singular : pluralDoTermo}`;

function nomeDoArquivo(nome: string): string {
  const base = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return `cliente-${base || "exportacao"}.csv`;
}

/** Pop-up "Exportar dados do cliente" (Figma CRM / 05A · Clientes · Exportar dados, 330:319621 desktop · 330:319889 mobile). */
export function ExportarClientePopup({ cliente, aoVoltar }: { cliente: ClientDetail; aoVoltar: () => void }) {
  const { dados } = useDadosComerciais(cliente.id);
  const { estado: contratos } = useContratosDoCliente(cliente.id);
  const [formato, setFormato] = useState<string>(FORMATOS[0].value);

  const carregando = dados.estado === "carregando" || contratos.situacao === "carregando";
  const projetos = dados.estado === "pronto" ? dados.projetos : [];
  const propostas = dados.estado === "pronto" ? dados.propostas : [];
  const listaDeContratos = contratos.situacao === "pronto" ? contratos.contratos : [];

  const detalheComercial = dados.estado === "carregando" ? "Carregando…" : dados.estado === "erro" ? "Indisponível agora" : `${plural(projetos.length, "projeto", "projetos")} · ${plural(propostas.length, "proposta", "propostas")}`;
  const detalheDeContratos = contratos.situacao === "carregando" ? "Carregando…" : contratos.situacao === "erro" ? "Indisponível agora" : plural(listaDeContratos.length, "contrato", "contratos");
  const registros: RegistroDoPopup[] = [
    { titulo: "Dados cadastrais", detalhe: "Razão social, contatos e endereço" },
    { titulo: "Projetos e propostas", detalhe: detalheComercial },
    { titulo: "Contratos e financeiro", detalhe: detalheDeContratos },
  ];

  function exportar() {
    const linhas: string[][] = [
      ["Dados cadastrais"],
      ["Campo", "Valor"],
      ["Nome", cliente.name],
      ["Tipo", ROTULO_TIPO[cliente.personType]],
      ["Razão social", cliente.legalName ?? ""],
      [cliente.personType === "pj" ? "CNPJ" : "CPF", documentoFormatado(cliente.personType, cliente.document) ?? ""],
      ["Telefone", telefoneFormatado(cliente.phone) ?? ""],
      ["E-mail", cliente.email ?? ""],
      ["Endereço", enderecoEmUmaLinha(cliente) ?? ""],
      ["Origem", cliente.origin ? ROTULO_ORIGEM[cliente.origin] : ""],
      ["Responsável", cliente.owner?.name ?? ""],
      ["Situação", cliente.active ? "Ativo" : "Inativo"],
      ["Cadastrado em", formatarData(cliente.createdAt)],
      ["Observações", cliente.notes ?? ""],
      [],
      ["Contatos"],
      ["Nome", "Papel", "Cargo", "Telefone", "E-mail", "Principal"],
      ...cliente.contacts.map((contato) => [contato.name, contato.role ? ROTULO_PAPEL[contato.role] : "", contato.jobTitle ?? "", telefoneFormatado(contato.phone) ?? "", contato.email ?? "", contato.isPrimary ? "Sim" : "Não"]),
    ];
    if (dados.estado === "pronto") {
      linhas.push([], ["Projetos"], ["Projeto", "Negócio", "UC", "Potência estimada (kWp)", "Consumo médio (kWh/mês)"],
        ...projetos.map(({ projeto, negocio }) => [ROTULO_INSTALACAO_SOLAR[projeto.installationType], negocio.titulo, projeto.consumerUnit, formatarNumero(projeto.estimatedPowerKwp), formatarNumero(projeto.averageConsumptionKwh)]));
      linhas.push([], ["Propostas"], ["Número", "Modelo", "Situação", "Negócio", "Criada em"],
        ...propostas.map(({ proposta, negocio }) => [String(proposta.number), proposta.templateName, proposta.status === "generated" ? "Gerada" : "Rascunho", negocio.titulo, formatarData(proposta.createdAt)]));
    }
    if (contratos.situacao === "pronto") {
      linhas.push([], ["Contratos"], ["Situação", "Vigência", "Assinado em"],
        ...listaDeContratos.map((contrato) => [SITUACAO_DO_CONTRATO[contrato.status].rotulo, vigenciaDoContrato(contrato), contrato.signedAt ? formatarData(contrato.signedAt) : ""]));
    }
    const blob = new Blob([textoDoCsv(linhas)], { type: "text/csv;charset=utf-8" });
    const endereco = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = endereco;
    link.download = nomeDoArquivo(cliente.name);
    link.click();
    URL.revokeObjectURL(endereco);
    aoVoltar();
  }

  return (
    <PopupPadrao tom="sucesso" icone={Download} titulo="Exportar dados do cliente" mensagem={`Gere um arquivo com as informações de ${cliente.name}.`} registros={registros}
      rotuloDoVoltar="Cancelar" voltarEmPerigo rotuloDaAcao="Exportar" iconeDaAcao={Download} acaoDesabilitada={carregando} aoConfirmar={exportar} aoVoltar={aoVoltar}>
      <CampoDeSelecao id="exportar-cliente-formato" rotulo="Formato" icone={FileText} opcoes={FORMATOS} valor={formato} aoMudar={setFormato} />
    </PopupPadrao>
  );
}

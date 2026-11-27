"use client";

import type { CompanyKey } from "@plugga/shared";
import { ArrowDownLeft, ArrowUpRight, Building2, Check, FileCode2, FileText, Info, Link2, Pencil, Plus, Truck, UploadIcon, UserRound, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from "react";

import { tamanhoDoArquivo, valorEmReais } from "../../lib/compras";
import {
  avisoDoValor,
  formatoPeloConteudo,
  lancamentosParaVincular,
  ORDEM_DOS_CAMPOS,
  ROTULO_DA_EMPRESA_NA_NOTA,
  validarNota,
  type CamposDaNota,
  type CampoDaNota,
  type ContraparteDaNota,
  type LancamentoParaNota,
  type NotaFiscal,
  type TipoDaNota,
} from "../../lib/notas-fiscais";
import { camposDaNota, editarNota } from "../../lib/notas-fiscais-acoes";
import { dadosDaNfe, podeLerOXml, sequenciaDeLeituras } from "@plugga/shared";
import { preencherComANfe } from "../../lib/notas-fiscais-xml";
import { PontoDaEmpresa } from "../suprimentos/empresa";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import { Alert, Button, CurrencyField, DatePicker, Dialog, TextField } from "../ui";
import styles from "./notas-fiscais.module.css";
import { SeletorEmCartoes, type OpcaoEmCartao } from "./seletor-em-cartoes";

const SEM_VINCULO = "__sem";
const TIPOS: readonly OpcaoEmCartao<TipoDaNota>[] = [
  { value: "entrada", titulo: "Entrada", descricao: "Emitida pela empresa para um cliente", icone: <ArrowDownLeft size={16} /> },
  { value: "saida", titulo: "Saída", descricao: "Recebida de um fornecedor", icone: <ArrowUpRight size={16} />, cor: "vermelha" },
];
type Tocado = CampoDaNota | "tipo";

/**
 * "Adicionar nota fiscal" no PROTÓTIPO: o registro manual de uma nota já emitida.
 * O arquivo vem primeiro: soltar o XML de uma NF-e preenche os campos vazios
 * (lib/notas-fiscais-xml.ts), no navegador; o PDF só é anexado. O tipo vem do
 * lado escolhido na tela; a empresa, do filtro. Salvar acrescenta a nota à lista
 * em memória (nada vai à API). O arquivo é conferido pelo conteúdo.
 */
export function AdicionarNotaFiscal({ hoje, tipoInicial, empresaInicial, nota: emEdicao, notas, contrapartes, lancamentos, aoCancelar, aoSalvar }: {
  hoje: string;
  tipoInicial: TipoDaNota;
  empresaInicial: CompanyKey | "";
  /** Em modo edição, a nota aberta: o modal vira "Editar nota fiscal", já preenchido; sem ela, é o cadastro. */
  nota?: NotaFiscal | null;
  notas: readonly NotaFiscal[];
  contrapartes: readonly ContraparteDaNota[];
  lancamentos: readonly LancamentoParaNota[];
  aoCancelar: () => void;
  aoSalvar: (nota: NotaFiscal) => void;
}) {
  const [campos, setCampos] = useState<CamposDaNota>(() => (emEdicao ? camposDaNota(emEdicao) : { tipo: tipoInicial, empresa: empresaInicial, numero: "", emitidaEm: hoje, valor: "", contraparteId: "", lancamento: "", arquivo: null }));
  const [erros, setErros] = useState<Partial<Record<CampoDaNota, string>>>({});
  const [tentou, setTentou] = useState(false);
  const [lidoDoXml, setLidoDoXml] = useState(false);
  // O que a pessoa mexeu: o XML não sobrescreve.
  // Na edição, o XML só completa o que está vazio: o que a nota já tem conta como mexido.
  const tocados = useRef(new Set<Tocado>(emEdicao ? ["tipo", "empresa", "emitidaEm"] : []));
  // Na edição, a própria nota não conta nas repetições (número e lançamento).
  const outras = emEdicao ? notas.filter((n) => n.id !== emEdicao.id) : notas;
  const camposAtuais = useRef(campos);
  camposAtuais.current = campos;
  const formRef = useRef<HTMLFormElement>(null);
  const leituras = useRef(sequenciaDeLeituras());
  const focar = useRef(false);
  const mudar = (parcial: Partial<CamposDaNota>) => setCampos((atuais) => ({ ...atuais, ...parcial }));
  const digitar = (campo: Tocado, parcial: Partial<CamposDaNota>) => { tocados.current.add(campo); mudar(parcial); };

  const contexto = { hoje, notas, contrapartes, lancamentos, registradaPor: "Você", novoId: `nova-${notas.length + 1}-${Date.now()}` };
  const validar = (c: CamposDaNota) => (emEdicao ? editarNota(notas, emEdicao.id, c, { hoje, contrapartes, lancamentos }) : validarNota(c, contexto));
  // Depois da primeira tentativa, os erros acompanham a digitação.
  const { erros: errosAgora } = validar(campos);
  const chaveDosErros = JSON.stringify(errosAgora);
  useEffect(() => { if (tentou) setErros(JSON.parse(chaveDosErros) as typeof errosAgora); }, [chaveDosErros, tentou]);
  useEffect(() => {
    if (!focar.current) return;
    focar.current = false;
    const primeiro = ORDEM_DOS_CAMPOS.find((c) => erros[c]);
    const alvo = primeiro ? formRef.current?.querySelector<HTMLElement>(`[data-campo="${primeiro}"] :is(input:not([hidden]), button, [tabindex])`) : null;
    alvo?.focus(); alvo?.scrollIntoView({ block: "center" });
  }, [erros]);

  const entrada = campos.tipo === "entrada";
  const papel = entrada ? "cliente" : "fornecedor";
  const opcoesDeContraparte = contrapartes.filter((c) => c.papel === papel).map((c) => ({ value: c.id, label: c.nome, icon: entrada ? <UserRound /> : <Truck /> }));
  const paraVincular = lancamentosParaVincular(lancamentos, outras, campos);
  const opcoesDeLancamento = [
    { value: SEM_VINCULO, label: "Sem vínculo", icon: <Link2 /> },
    ...paraVincular.map(({ lancamento: l, jaTemNota }) => ({
      value: l.codigo, label: `${l.codigo} · ${l.descricao}`, icon: <Link2 />, aside: valorEmReais(l.valor) ?? undefined,
      description: jaTemNota ? `Já tem a nota nº ${jaTemNota}` : `${contrapartes.find((c) => c.id === l.contraparteId)?.nome ?? ""} · ${l.situacao}`,
      ...(jaTemNota ? { disabled: true } : {}),
    })),
  ];
  const escolhido = campos.lancamento ? lancamentos.find((l) => l.codigo === campos.lancamento) ?? null : null;
  const empresas = (["plugga", "waze"] as const).map((v) => ({ value: v, label: ROTULO_DA_EMPRESA_NA_NOTA[v], icon: <PontoDaEmpresa empresa={v} /> }));

  function trocarTipo(tipo: TipoDaNota) {
    if (tipo !== campos.tipo) digitar("tipo", { tipo, contraparteId: "", lancamento: "" });
  }
  function escolherLancamento(codigo: string) {
    tocados.current.add("lancamento");
    if (codigo === SEM_VINCULO) { mudar({ lancamento: "" }); return; }
    const l = lancamentos.find((x) => x.codigo === codigo);
    // Escolher o lançamento completa o cliente (ou fornecedor) e o valor, se ainda vazios.
    mudar({ lancamento: codigo, ...(l && !campos.contraparteId ? { contraparteId: l.contraparteId } : {}), ...(l && !campos.valor ? { valor: l.valor } : {}) });
  }
  /**
   * Anexa o arquivo na hora; sendo XML de até 2 MB, lê e preenche o que ainda está vazio. PDF,
   * XML grande demais ou que não é NF-e só anexa (o tamanho acima de 25 MB é recusado ao salvar,
   * sem ler o conteúdo). Só a leitura mais recente vale: trocar de arquivo descarta a anterior.
   */
  async function anexar(arquivo: CamposDaNota["arquivo"], conteudo: File | null, leitura: number) {
    setLidoDoXml(false);
    mudar({ arquivo });
    if (!arquivo || !conteudo || arquivo.formato !== "xml" || !podeLerOXml(arquivo.tamanho)) return;
    const texto = await conteudo.text();
    if (!leituras.current.vale(leitura)) return;
    const { campos: preenchidos, preenchidos: quais } = preencherComANfe({ ...camposAtuais.current, arquivo }, dadosDaNfe(texto), { contrapartes, tocados: tocados.current });
    setCampos(preenchidos);
    setLidoDoXml(quais.length > 0);
  }

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    const { erros: encontrados, nota } = validar(campos);
    setTentou(true);
    if (!nota) { focar.current = true; setErros(encontrados); return; }
    aoSalvar(nota);
  }

  const quantosErros = Object.keys(erros).length;
  return <Dialog title={emEdicao ? "Editar nota fiscal" : "Adicionar nota fiscal"} icon={emEdicao ? <Pencil size={20} /> : <FileText size={20} />} onClose={aoCancelar}
    description={emEdicao ? `Altere os dados da nota nº ${emEdicao.numero}. O que já está preenchido fica como está.` : "Registro manual de uma nota já emitida, com o PDF ou o XML."}
    footer={<Button type="submit" form="form-nota-fiscal" icon={emEdicao ? <Check size={16} /> : <Plus size={16} />}>{emEdicao ? "Salvar alterações" : "Adicionar nota"}</Button>}>
    <form ref={formRef} id="form-nota-fiscal" className="ui-dialog-form" onSubmit={salvar} noValidate>
      {tentou && quantosErros ? <Alert tone="danger" title={quantosErros === 1 ? "Confira o campo destacado." : `Confira os ${quantosErros} campos destacados.`} /> : null}

      <section className="ui-dialog-section">
        <SeletorEmCartoes legenda="Tipo da nota" nome="tipo-da-nota" valor={campos.tipo} aoMudar={trocarTipo} opcoes={TIPOS} />
        <div data-campo="arquivo"><ArquivoDaNota valor={campos.arquivo} erro={erros.arquivo} iniciar={() => leituras.current.nova()} vale={(n) => leituras.current.vale(n)}
          aoMudar={(arquivo, conteudo, leitura) => void anexar(arquivo, conteudo, leitura)} /></div>
        {lidoDoXml ? <p className={styles.lidoDoXml} role="status"><Info size={14} aria-hidden="true" />Dados lidos do XML; confira antes de salvar.</p> : null}

        <div className="ui-dialog-grid">
          <div data-campo="empresa">
            <CampoDeMenu label="Empresa" required options={empresas} value={campos.empresa || undefined} icon={<Building2 />} placeholder="Selecione a empresa" error={erros.empresa}
              onChange={(v) => { if (v !== campos.empresa) digitar("empresa", { empresa: v as CompanyKey, lancamento: "" }); }} />
          </div>
          <div data-campo="lancamento"><CampoDeMenu label="Lançamento vinculado" options={opcoesDeLancamento} value={campos.empresa ? campos.lancamento || SEM_VINCULO : undefined} icon={<Link2 />} placeholder="Escolha a empresa primeiro"
            disabled={!campos.empresa} error={erros.lancamento} sempreComBusca dicaDaBusca="Buscar código ou descrição…"
            onChange={escolherLancamento} /></div>
        </div>
        <div className="ui-dialog-grid">
          <div data-campo="contraparteId"><CampoDeMenu label={entrada ? "Cliente" : "Fornecedor"} required options={opcoesDeContraparte} value={campos.contraparteId || undefined}
            icon={entrada ? <UserRound /> : <Truck />} placeholder={entrada ? "Selecione o cliente" : "Selecione o fornecedor"} sempreComBusca
            dicaDaBusca={entrada ? "Buscar cliente…" : "Buscar fornecedor…"} error={erros.contraparteId}
            onChange={(v) => { if (v !== campos.contraparteId) digitar("contraparteId", { contraparteId: v, lancamento: "" }); }} /></div>
          <div data-campo="numero"><TextField label="Número" required inputMode="numeric" maxLength={14} placeholder="Ex.: 1287" value={campos.numero}
            onChange={(e) => digitar("numero", { numero: e.target.value })} error={erros.numero} /></div>
          <div data-campo="emitidaEm" className={styles.semAjuda}><DatePicker label="Data de emissão" required max={hoje} value={campos.emitidaEm} onChange={(v) => digitar("emitidaEm", { emitidaEm: v })} error={erros.emitidaEm} hint="" /></div>
          <div data-campo="valor"><CurrencyField label="Valor" required mascaraDeCentavos value={campos.valor} onValueChange={(v) => digitar("valor", { valor: v })} error={erros.valor}
            hint={avisoDoValor(campos.valor, escolhido) ? `Difere do lançamento (${valorEmReais(escolhido!.valor)}). Pode salvar assim.` : undefined} /></div>
        </div>
      </section>
    </form>
  </Dialog>;
}

/** Um arquivo só, PDF ou XML: o formato sai dos primeiros bytes, não do nome. */
function ArquivoDaNota({ valor, erro, iniciar, vale, aoMudar }: {
  valor: CamposDaNota["arquivo"]; erro: string | undefined;
  /** Abre uma leitura nova (a anterior fica obsoleta); `vale` diz se ela ainda é a mais recente. */
  iniciar: () => number; vale: (leitura: number) => boolean;
  aoMudar: (arquivo: CamposDaNota["arquivo"], conteudo: File | null, leitura: number) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);
  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    const leitura = iniciar();
    const inicio = new Uint8Array(await arquivo.slice(0, 64).arrayBuffer());
    if (!vale(leitura)) return;
    aoMudar({ nome: arquivo.name, tamanho: arquivo.size, formato: formatoPeloConteudo(inicio) }, arquivo, leitura);
  }
  const soltar = (e: DragEvent) => { e.preventDefault(); setArrastando(false); void escolher(e.dataTransfer.files[0]); };
  return <div className="ui-field">
    <label htmlFor={id}>Arquivo da nota</label>
    <input ref={input} id={id} hidden type="file" accept=".pdf,.xml,application/pdf,application/xml,text/xml"
      onChange={(e) => { void escolher(e.target.files?.[0]); e.target.value = ""; }} />
    {valor ? <ul className={`ui-file-list ${styles.arquivoEscolhido}`}>
      <li data-invalido={Boolean(erro) || undefined}>
        {valor.formato === "xml" ? <FileCode2 size={18} aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}
        <span><strong>{valor.nome}</strong><small>{valor.formato ? (valor.formato === "xml" ? "XML" : "PDF") : "Formato não reconhecido"} · {tamanhoDoArquivo(valor.tamanho)}</small></span>
        <Button icon={<XIcon />} iconOnly size="sm" variant="secondary" aria-label={`Remover ${valor.nome}`} onClick={() => aoMudar(null, null, iniciar())} />
      </li>
    </ul> : <div className={`ui-file-dropzone ${styles.soltar}`} data-dragging={arrastando || undefined}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
      onDragEnter={(e) => { e.preventDefault(); setArrastando(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false); }}
      onDrop={soltar}>
      <UploadIcon size={22} aria-hidden="true" />
      <p>Arraste o PDF (DANFE) ou o XML da nota</p>
      <Button variant="secondary" size="sm" icon={<UploadIcon />} onClick={() => input.current?.click()} aria-describedby={erro ? `${id}-ajuda` : undefined}>Selecionar arquivo</Button>
    </div>}
    {erro ? <p id={`${id}-ajuda`} className="ui-field-error" role="alert">Erro: {erro}</p> : null}
  </div>;
}

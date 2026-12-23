"use client";

import type { LeadDocument, LeadDocumentCategory } from "@plugga/shared";
import { Check, FileText, FolderOpen, Upload, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type DragEvent } from "react";

import { tamanhoDocumento } from "../../../lib/documentos-lead";
import { FecharModal } from "../../modal";
import { CampoDeSelecao, ModalPadrao, estilosDoModal } from "../base/modal-padrao";
import {
  FORMATOS_ACEITOS,
  ROTULO_DA_CATEGORIA,
  enviarDocumento,
  problemaDoArquivo,
  type DocumentoDoCliente,
  type EnvioEmCurso,
  type NegocioDoCliente,
} from "./documentos-dados";
import estilos from "./documentos-modais.module.css";
import folha from "./folha-mobile.module.css";

type Item = {
  chave: string;
  arquivo: File;
  estado: "pronto" | "enviando" | "enviado" | "erro";
  percentual: number;
  mensagem: string | null;
};

const CATEGORIAS = (Object.keys(ROTULO_DA_CATEGORIA) as LeadDocumentCategory[]).map((value) => ({ value, label: ROTULO_DA_CATEGORIA[value] }));

/** Modal "Anexar documento" (Figma 337:347806 desktop, 337:348545 mobile). O envio é ao negócio do cliente; com mais de um, aparece o campo Negócio. */
export function AnexarDocumentoModal({ negocios, aoAnexar, aoFechar }: { negocios: NegocioDoCliente[] | "erro" | null; aoAnexar: (documento: DocumentoDoCliente) => void; aoFechar: () => void }) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const envios = useRef(new Map<string, EnvioEmCurso>());
  const contador = useRef(0);
  const [categoria, setCategoria] = useState<LeadDocumentCategory>("documento_do_cliente");
  const [itens, setItens] = useState<Item[]>([]);
  const [arrastando, setArrastando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const atualizar = useCallback((chave: string, mudanca: Partial<Item>) => setItens((atuais) => atuais.map((item) => item.chave === chave ? { ...item, ...mudanca } : item)), []);
  useEffect(() => () => envios.current.forEach((envio) => envio.cancelar()), []);

  function adicionar(lista: FileList | File[]) {
    const novos = Array.from(lista).map((arquivo): Item => {
      const problema = problemaDoArquivo(arquivo);
      return { chave: `${id}-${contador.current++}`, arquivo, estado: problema ? "erro" : "pronto", percentual: 0, mensagem: problema };
    });
    setItens((atuais) => [...atuais, ...novos]);
  }

  function remover(chave: string) {
    envios.current.get(chave)?.cancelar();
    envios.current.delete(chave);
    setItens((atuais) => atuais.filter((item) => item.chave !== chave));
  }

  const aEnviar = itens.filter((item) => item.estado === "pronto");
  const semLeitura = negocios === "erro";
  const negocio = semLeitura ? undefined : negocios?.[0];

  async function anexar() {
    if (!negocio || aEnviar.length === 0 || enviando) return;
    setEnviando(true);
    let falhou = false;
    for (const item of aEnviar) {
      atualizar(item.chave, { estado: "enviando", percentual: 0, mensagem: null });
      const envio = enviarDocumento(negocio.id, item.arquivo, categoria, (percentual) => atualizar(item.chave, { percentual }));
      envios.current.set(item.chave, envio);
      const resultado = await envio.resultado;
      envios.current.delete(item.chave);
      if (resultado.ok) {
        atualizar(item.chave, { estado: "enviado", percentual: 100, mensagem: null });
        aoAnexar({ ...(resultado.documento as LeadDocument), negocio });
      } else if (!resultado.cancelado) {
        falhou = true;
        atualizar(item.chave, { estado: "erro", mensagem: resultado.mensagem });
      }
    }
    setEnviando(false);
    if (!falhou) aoFechar();
  }

  function soltar(evento: DragEvent<HTMLButtonElement>) {
    evento.preventDefault();
    setArrastando(false);
    if (!enviando) adicionar(evento.dataTransfer.files);
  }

  return (
    <ModalPadrao
      titulo="Anexar documento"
      subtitulo="Envie arquivos para a ficha do cliente."
      icone={Upload}
      cabecalho="grande"
      larguraDoModal={512}
      rodapeCheioNoMobile
      aoFechar={aoFechar}
      saidaAnimada={!enviando}
      className={folha.folha}
      rodape={<>
        <FecharModal>{(fechar) => <button type="button" className={estilosDoModal.texto} onClick={fechar}>Cancelar</button>}</FecharModal>
        <button type="button" className={estilosDoModal.primario} disabled={aEnviar.length === 0 || enviando || !negocio} onClick={() => void anexar()}>
          <Upload size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
          {enviando ? "Enviando…" : aEnviar.length > 1 ? `Anexar ${aEnviar.length} documentos` : "Anexar documento"}
        </button>
      </>}
    >
      <div className={estilos.anexar}>
        <CampoDeSelecao id={`${id}-categoria`} rotulo="Categoria" icone={FolderOpen} opcoes={CATEGORIAS} valor={categoria} aoMudar={(valor) => setCategoria(valor as LeadDocumentCategory)} desabilitado={enviando} />
        {semLeitura ? <p className={estilos.erroDoEnvio} role="alert">Não foi possível carregar os negócios do cliente. Feche esta janela e tente de novo.</p> : null}
        {itens.length && negocios && !semLeitura && !negocio ? <p className={estilos.erroDoEnvio} role="alert">Este cliente ainda não tem negócio. Os documentos são anexados a um negócio.</p> : null}

        <input ref={entrada} hidden type="file" multiple accept={FORMATOS_ACEITOS} aria-label="Escolher arquivos" onChange={(evento) => { adicionar(evento.target.files ?? []); evento.target.value = ""; }} />
        <button type="button" className={estilos.zona} data-arrastando={arrastando} data-desabilitada={enviando} disabled={enviando}
          onClick={() => entrada.current?.click()}
          onDragOver={(evento) => { evento.preventDefault(); setArrastando(true); }}
          onDragLeave={() => setArrastando(false)}
          onDrop={soltar}>
          <span className={estilos.zonaIcone} aria-hidden="true"><Upload size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <strong>Arraste os arquivos aqui</strong>
          <span>ou clique para selecionar · PDF, JPG, PNG, DOCX ou XLSX até 25 MB</span>
        </button>

        {itens.length ? <ul className={estilos.arquivos} aria-label="Arquivos escolhidos">
          {itens.map((item) => <li key={item.chave} className={estilos.arquivo} data-estado={item.estado}>
            <span className={estilos.arquivoIcone} aria-hidden="true"><FileText size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <div className={estilos.arquivoTexto}>
              <strong title={item.arquivo.name}>{item.arquivo.name}</strong>
              {item.estado === "enviando"
                ? <><span className={estilos.progresso} role="progressbar" aria-label={`Enviando ${item.arquivo.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.percentual}><i style={{ width: `${item.percentual}%` }} /></span><span>Enviando… {item.percentual}%</span></>
                : <span>{item.estado === "erro" ? item.mensagem : `${tamanhoDocumento(item.arquivo.size)} · ${item.estado === "enviado" ? "Anexado" : "Pronto para anexar"}`}</span>}
            </div>
            {item.estado === "enviado"
              ? <span className={estilos.estado} data-tom="ok" role="img" aria-label="Anexado"><Check size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>
              : item.estado === "pronto" && enviando
                ? <span className={estilos.estado} data-tom="ok" role="img" aria-label="Na fila"><Check size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>
                : <button type="button" className={estilos.estado} data-tom={item.estado === "pronto" ? "ok" : undefined} aria-label={item.estado === "enviando" ? `Cancelar envio de ${item.arquivo.name}` : `Remover ${item.arquivo.name}`} onClick={() => remover(item.chave)}>
                  {item.estado === "pronto" ? <Check size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" className={estilos.iconeOk} /> : null}
                  <X size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" className={item.estado === "pronto" ? estilos.iconeRemover : undefined} />
                </button>}
          </li>)}
        </ul> : null}
      </div>
    </ModalPadrao>
  );
}

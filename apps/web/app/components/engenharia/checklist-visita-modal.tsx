"use client";

import { checklistVisitaSolarSchema, type ChecklistVisitaSolar, type OrdemDeServico } from "@plugga/shared";
import { Save, SquareCheck, Upload } from "lucide-react";
import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { DescartarSolar } from "../pipelines/descartar-solar";
import { AnexoSolar, ErroSolar, FormularioSolar, LinhaEditavelSolar, ListaSolar, ModalSolar } from "../pipelines/modal-solar";

const CAMPOS: { chave: keyof ChecklistVisitaSolar; titulo: string; exemplo: string }[] = [
  { chave: "estrutura", titulo: "Estrutura e cobertura", exemplo: "Descreva a estrutura e a cobertura" },
  { chave: "area", titulo: "Área disponível", exemplo: "Informe a área disponível" },
  { chave: "padraoEntrada", titulo: "Padrão de entrada", exemplo: "Descreva o padrão de entrada" },
  { chave: "sombreamento", titulo: "Sombreamento", exemplo: "Descreva as condições de sombreamento" },
];

/** Checklist da visita — Figma 245:117360 (desktop) / 245:117457 (mobile). */
export function ChecklistVisitaModal({ ordem, ocupado, aoFechar, aoEnviarFotos, aoSalvar }: {
  ordem: OrdemDeServico; ocupado: boolean; aoFechar: () => void;
  aoEnviarFotos: (arquivos: File[]) => Promise<boolean>; aoSalvar: (dados: ChecklistVisitaSolar) => Promise<boolean>;
}) {
  const [dados, setDados] = useState<ChecklistVisitaSolar>({ estrutura: "", area: "", padraoEntrada: "", sombreamento: "" });
  const [erro, setErro] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const formulario = useId();
  function fechar() { if (ocupado) return; if (Object.values(dados).some(Boolean)) setConfirmar(true); else aoFechar(); }
  async function salvar() {
    setErro(null);
    const validado = checklistVisitaSolarSchema.safeParse(dados);
    if (!validado.success) { setErro("Confira e preencha os quatro itens da vistoria."); return; }
    if (!ordem.fotos.length) { setErro("Anexe ao menos uma foto da visita."); return; }
    if (await aoSalvar(validado.data)) aoFechar(); else setErro("Não foi possível salvar a vistoria. Confira a conexão e tente novamente.");
  }
  return typeof document === "undefined" ? null : createPortal(<>
    <ModalSolar titulo="Checklist da visita" descricao={`${ordem.codigo} · Visita técnica.\nConfira cada item antes de salvar.`} icone={SquareCheck} aoFechar={fechar}
      formulario={formulario} rotuloDaAcao={ocupado ? "Salvando…" : "Salvar vistoria"} iconeDaAcao={Save} ocupado={ocupado}>
      <FormularioSolar id={formulario} aoEnviar={() => void salvar()}>
        {erro ? <ErroSolar>{erro}</ErroSolar> : null}
        <ListaSolar>
          {CAMPOS.map(({ chave, titulo, exemplo }) => <LinhaEditavelSolar key={chave} titulo={titulo} valor={dados[chave]} placeholder={exemplo} maxLength={500} desabilitado={ocupado}
            aoAlterar={(valor) => setDados((atual) => ({ ...atual, [chave]: valor }))}
            selo={dados[chave].trim() ? { texto: "Conferido", tom: "verde" } : { texto: "Pendente", tom: "ambar" }} />)}
        </ListaSolar>
        <AnexoSolar titulo="Anexar fotos da visita" detalhe={ordem.fotos.length ? `${ordem.fotos.length} foto(s) anexada(s)` : "Cobertura, padrão e local do inversor"} icone={Upload} aceita="image/png,image/jpeg" multiplo desabilitado={ocupado}
          aoEscolher={(arquivos) => { void aoEnviarFotos(arquivos).then((ok) => { if (!ok) setErro("Não foi possível anexar as fotos. Confira os arquivos e tente novamente."); }); }} />
      </FormularioSolar>
    </ModalSolar>
    {confirmar ? <DescartarSolar titulo="Descartar checklist?" mensagem="Os dados ainda não salvos serão descartados; as fotos anexadas permanecem na OS." aoDescartar={aoFechar} aoVoltar={() => setConfirmar(false)} /> : null}
  </>, document.body);
}

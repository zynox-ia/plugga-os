"use client";

import { ASSINATURA_MAX_BYTES, type OrdemDeServico, type TipoAssinaturaVisitaSolar } from "@plugga/shared";
import { Check, Pencil, Target } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Button, Dialog, SelectField, TextField } from "../ui";
import modal from "../pipelines/atendimento-inicial.module.css";
import lista from "../pipelines/cotacoes-proposta.module.css";
import styles from "./assinaturas-visita.module.css";

export type ResultadoVisita = "escopo_confirmado" | "escopo_alterado";
export function AssinaturasVisitaModal({ ordem, ocupado, erro, aoFechar, aoAssinar, aoConcluir }: {
  ordem: OrdemDeServico; ocupado: boolean; aoFechar: () => void;
  erro: string | null;
  aoAssinar: (papel: TipoAssinaturaVisitaSolar, arquivo: Blob) => Promise<boolean>;
  aoConcluir: (resultado: ResultadoVisita) => void;
}) {
  const [resultado, setResultado] = useState<ResultadoVisita>("escopo_confirmado");
  const [assinando, setAssinando] = useState<TipoAssinaturaVisitaSolar | null>(null);
  const assinaturas = ordem.assinaturasVisita;
  return typeof document === "undefined" ? null : createPortal(<>
    <Dialog title="Assinaturas da vistoria" description={`${ordem.codigo} · Visita técnica. As assinaturas são opcionais para concluir.`} icon={<Pencil />} size="estreita" className={`${modal.dialogo} ${styles.dialogo}`} saidaAnimada={false} onClose={aoFechar}
      footer={<Button icon={<Check />} disabled={ocupado} onClick={() => aoConcluir(resultado)}>Concluir OS</Button>}>
      <div className={styles.conteudo}>
        {erro ? <p role="alert" className="aviso aviso--erro">{erro}</p> : null}
        <SelectField label="Resultado" value={resultado} onChange={(valor) => setResultado(valor as ResultadoVisita)} placeholderIcon={<Target />} options={[{ value: "escopo_confirmado", label: "Escopo confirmado", icon: <Target /> }, { value: "escopo_alterado", label: "Escopo alterado", icon: <Target /> }]} disabled={ocupado} />
        <div className={lista.lista}><div className={lista.linha}><div><strong>Checklist e fotos</strong><span>{ordem.checklistVisita ? "4 verificações" : "Checklist pendente"} e {ordem.fotos.length} foto(s)</span></div><span className={lista.selo}>{ordem.checklistVisita ? "Completo" : "Pendente"}</span></div></div>
        {(["tecnico", "representante"] as const).map((papel) => {
          const pessoa = papel === "tecnico" ? ordem.tecnico?.nome ?? "responsável pela visita" : ordem.contatoVisita || "representante do lead";
          const existente = assinaturas?.[papel];
          return <button key={papel} type="button" className={`${modal.upload} ${styles.assinatura}`} disabled={ocupado} onClick={() => setAssinando(papel)}>
            <Pencil size={16} aria-hidden="true" /><strong>{existente ? "Assinatura registrada" : `Assinatura de ${pessoa}`}</strong><span>{papel === "tecnico" ? "Responsável pela visita" : "Representante do lead"}{existente ? " · toque para substituir" : " · opcional"}</span>
          </button>;
        })}
      </div>
    </Dialog>
    {assinando ? <CapturarAssinatura papel={assinando} ocupado={ocupado} aoFechar={() => setAssinando(null)} aoSalvar={async (imagem) => { const salva = await aoAssinar(assinando, imagem); if (salva) setAssinando(null); return salva; }} /> : null}
  </>, document.body);
}

function CapturarAssinatura({ papel, ocupado, aoFechar, aoSalvar }: { papel: TipoAssinaturaVisitaSolar; ocupado: boolean; aoFechar: () => void; aoSalvar: (imagem: Blob) => Promise<boolean> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const desenhando = useRef(false);
  const [assinou, setAssinou] = useState(false);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  useEffect(() => { const ctx = canvas.current?.getContext("2d"); if (ctx) { ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#003333"; } }, []);
  function ponto(e: PointerEvent<HTMLCanvasElement>) { const r = e.currentTarget.getBoundingClientRect(); return [(e.clientX - r.left) * e.currentTarget.width / r.width, (e.clientY - r.top) * e.currentTarget.height / r.height] as const; }
  function desenharNome() {
    const c = canvas.current; const ctx = c?.getContext("2d");
    if (!c || !ctx || nome.trim().length < 3) { setErro("Informe pelo menos três caracteres para assinar com o nome."); return; }
    ctx.clearRect(0, 0, c.width, c.height); ctx.fillStyle = "#003333"; ctx.font = "italic 44px cursive"; ctx.fillText(nome.trim(), 24, 95, c.width - 48); setAssinou(true); setErro("");
  }
  function fechar() { if (ocupado) return; if (assinou) setConfirmar(true); else aoFechar(); }
  async function salvar() {
    if (!assinou || !canvas.current) { setErro("Assine no quadro ou use o nome digitado."); return; }
    const imagem = await new Promise<Blob | null>((resolver) => canvas.current!.toBlob(resolver, "image/png"));
    if (!imagem || imagem.size > ASSINATURA_MAX_BYTES) { setErro("Não foi possível preparar a assinatura. Tente novamente."); return; }
    if (!await aoSalvar(imagem)) setErro("Não foi possível salvar a assinatura. Confira a conexão e tente novamente.");
  }
  return <><Dialog title={papel === "tecnico" ? "Assinatura da técnica" : "Assinatura do representante"} description="Assine no quadro ou use o nome digitado." icon={<Pencil />} onClose={fechar} saidaAnimada={false} footer={<Button disabled={ocupado} onClick={() => void salvar()}>{ocupado ? "Salvando…" : "Salvar assinatura"}</Button>}>
    <div className={styles.captura}>{erro ? <p role="alert" className="aviso aviso--erro">{erro}</p> : null}
      <canvas ref={canvas} className={styles.canvas} width={640} height={150} role="img" aria-label={assinou ? "Assinatura preenchida" : "Quadro para desenhar a assinatura"}
        onPointerDown={(evento) => { if (ocupado) return; desenhando.current = true; evento.currentTarget.setPointerCapture(evento.pointerId); const ctx = evento.currentTarget.getContext("2d"); const [x, y] = ponto(evento); ctx?.beginPath(); ctx?.moveTo(x, y); }}
        onPointerMove={(evento) => { if (!desenhando.current) return; const ctx = evento.currentTarget.getContext("2d"); const [x, y] = ponto(evento); ctx?.lineTo(x, y); ctx?.stroke(); setAssinou(true); }} onPointerUp={() => { desenhando.current = false; }} onPointerCancel={() => { desenhando.current = false; }} />
      <Button variant="secondary" size="sm" disabled={ocupado || !assinou} onClick={() => { const c = canvas.current; c?.getContext("2d")?.clearRect(0, 0, c.width, c.height); setAssinou(false); }}>Limpar assinatura</Button>
      <TextField label="Nome para assinar" value={nome} maxLength={200} disabled={ocupado} onChange={(evento) => setNome(evento.target.value)} />
      <Button variant="secondary" size="sm" disabled={ocupado} onClick={desenharNome}>Assinar com nome digitado</Button>
    </div>
  </Dialog>{confirmar ? <Dialog title="Descartar assinatura?" description="A assinatura ainda não foi salva." variant="danger" cancelText="Continuar" onClose={() => setConfirmar(false)} footer={<Button variant="danger" onClick={aoFechar}>Descartar</Button>}><p>Deseja sair sem salvar?</p></Dialog> : null}</>;
}

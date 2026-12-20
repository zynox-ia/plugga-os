import estilos from "./modal-de-atividade.module.css";

/** Plugga/Interruptor num cartão (10E "Avisar o responsável", 10F "Avisar o cliente"). Sem endpoint, fica desabilitado. */
export function InterruptorDesabilitado({ titulo, descricao }: { titulo: string; descricao: string }) {
  return (
    <div className={estilos.interruptor} data-desabilitado="">
      <button type="button" role="switch" aria-checked="false" aria-label={titulo} disabled />
      <div><strong>{titulo}</strong><span>{descricao}</span></div>
    </div>
  );
}

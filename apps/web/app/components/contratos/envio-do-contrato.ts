/** A API cria em rascunho (selo "Em revisão"); o envio para assinatura é uma segunda chamada, que pode ser recusada. */
export const MENSAGEM_NAO_ENVIADO = 'O contrato foi criado, mas ficou "Em revisão" e não foi enviado para assinatura.';

type Resposta = { ok: true; data?: unknown } | { ok: false; message: string };

export type ResultadoDoEnvio =
  | { tipo: "concluido"; id: string }
  | { tipo: "nao-criado"; mensagem: string }
  | { tipo: "nao-enviado"; id: string; mensagem: string };

export async function criarEEnviarContrato({ idJaCriado, criar, enviar }: {
  /** Contrato criado numa tentativa anterior: repetir não cria outro. */
  idJaCriado: string | null;
  criar: () => Promise<Resposta>;
  enviar: (id: string) => Promise<Resposta>;
}): Promise<ResultadoDoEnvio> {
  let id = idJaCriado;
  if (!id) {
    const criacao = await criar();
    if (!criacao.ok) return { tipo: "nao-criado", mensagem: criacao.message || "Não foi possível criar o contrato." };
    id = (criacao.data as { id: string }).id;
  }
  try {
    const envio = await enviar(id);
    if (envio.ok) return { tipo: "concluido", id };
  } catch {
    // O contrato já existe: o id precisa sobreviver à falha.
  }
  return { tipo: "nao-enviado", id, mensagem: MENSAGEM_NAO_ENVIADO };
}

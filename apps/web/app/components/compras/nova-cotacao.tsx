import { ARQUIVO_DE_COMPRA_MAX_BYTES, tiposDeArquivoDeCompra, type PedidoDeCompra } from "@plugga/shared";

import { lerErro, type ErroDoFormulario } from "../../lib/clientes";

/** Envia um formulário com arquivo (multipart) e devolve o pedido atualizado ou o erro no formato dos formulários. */
export async function enviarComArquivo(caminho: string, formulario: FormData): Promise<{ ok: true; dados: PedidoDeCompra } | { ok: false; erro: ErroDoFormulario }> {
  try {
    const resposta = await fetch(caminho, { method: "POST", body: formulario });
    const dados = await resposta.json().catch(() => null);
    if (!resposta.ok) return { ok: false, erro: lerErro(dados, "Não foi possível enviar o arquivo. Tente de novo.") };
    return { ok: true, dados: dados as PedidoDeCompra };
  } catch {
    return { ok: false, erro: { mensagem: "Sem conexão com o servidor. Tente de novo.", porCampo: {} } };
  }
}

/** Confere tipo e tamanho antes do envio; a API confere de novo pelo conteúdo. */
export function problemaDoArquivo(arquivo: File | undefined): string | null {
  if (!arquivo) return null;
  if (!(tiposDeArquivoDeCompra as readonly string[]).includes(arquivo.type)) return "envie PDF, JPG ou PNG.";
  if (arquivo.size > ARQUIVO_DE_COMPRA_MAX_BYTES) return "o arquivo passa de 25 MB.";
  return null;
}

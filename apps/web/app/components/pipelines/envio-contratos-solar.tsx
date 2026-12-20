"use client";

import { Building2, Check, ArrowUpRight } from "lucide-react";
import { useState } from "react";

import { hojeNoFuso } from "../../lib/negocios";
import { CampoSolar, DataSolar } from "./campos-solar";
import { AnexoGrandeSolar, ModalSolar } from "./modal-solar";

/**
 * Envio para Contratos — Figma 245:117965 (desktop) / 245:118047 (mobile).
 * Não há registro de envio na API: o comprovante só é escolhido na tela e o botão de confirmar fica desabilitado.
 */
export function EnvioParaContratosSolar({ aoFechar }: { aoFechar: () => void }) {
  const [data, setData] = useState(hojeNoFuso());
  const [comprovante, setComprovante] = useState<string | null>(null);
  return (
    <ModalSolar titulo="Envio para Contratos" descricao={"Após o registro, o negócio avança\npara a validação do kit."} icone={ArrowUpRight} aoFechar={aoFechar}
      rotuloDaAcao="Confirmar envio" iconeDaAcao={Check} acaoDesabilitada>
      <CampoSolar rotulo="Destino" icone={Building2} valor="Gestão de Contratos" somenteLeitura />
      <DataSolar rotulo="Data" valor={data} aoAlterar={setData} />
      <AnexoGrandeSolar titulo="Anexar comprovante de envio" detalhe="Evidência do envio externo · PDF, JPG ou PNG" aceita=".pdf,.jpg,.jpeg,.png" obrigatorio arquivo={comprovante}
        aoEscolher={([arquivo]) => setComprovante(arquivo?.name ?? null)} />
    </ModalSolar>
  );
}

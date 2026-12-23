"use client";

import type { CompanyKey } from "@plugga/shared";
import { Building2, Download, Receipt } from "lucide-react";
import { useState, type FormEvent } from "react";

import { lerErro } from "../../lib/clientes";
import { hrefDoZip, mesesParaBaixar, tiposDoZip, type TipoDoZip } from "../../lib/cobranca-manual";
import { hojeEmManaus, ROTULO_DA_EMPRESA } from "../../lib/compras";
import { FiltroDePeriodo, type EscolhaDePeriodo } from "../filtro-de-periodo";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import { Alert, Button, Dialog } from "../ui";
import styles from "./ficha.module.css";
import { fraseDaRecusa } from "../../lib/recusa-da-api";

/**
 * "Baixar comprovantes" (PLU-337): os comprovantes atuais do mês num .zip, com o
 * nome padronizado, para a contabilidade. Até 500 arquivos; acima, a API pede um
 * período menor e a tela mostra o motivo.
 */
export function BaixarComprovantes({ empresaInicial, alcance, aoFechar }: { empresaInicial: CompanyKey | null; alcance: { saidas: boolean; entradas: boolean }; aoFechar: () => void }) {
  const meses = mesesParaBaixar(hojeEmManaus());
  const tipos = tiposDoZip(alcance);
  const [empresa, setEmpresa] = useState<CompanyKey | "">(empresaInicial ?? "");
  const [escolha, setEscolha] = useState<EscolhaDePeriodo>({ atalho: meses[0]!.value, intervalo: null });
  const [tipo, setTipo] = useState<TipoDoZip>(tipos[0]!.value);
  const [erro, setErro] = useState<string | null>(null);
  const [baixando, setBaixando] = useState(false);

  async function baixar(evento: FormEvent) {
    evento.preventDefault();
    // Atalho e intervalo livre são exclusivos; sem nenhum dos dois (Limpar), vale o mês de hoje.
    const periodo = escolha.intervalo ?? meses.find((m) => m.value === escolha.atalho) ?? meses[0]!;
    setBaixando(true); setErro(null);
    try {
      const resposta = await fetch(hrefDoZip({ empresa: empresa || null, de: periodo.de, ate: periodo.ate, tipo }));
      if (!resposta.ok) { setErro(fraseDaRecusa(lerErro(await resposta.json().catch(() => null), "Não foi possível montar o .zip. Tente de novo."))); return; }
      const nome = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(resposta.headers.get("content-disposition") ?? "")?.[1];
      const url = URL.createObjectURL(await resposta.blob());
      const link = document.createElement("a");
      link.href = url; link.download = nome ? decodeURIComponent(nome) : `comprovantes ${periodo.de} a ${periodo.ate}.zip`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      aoFechar();
    } catch {
      setErro("Sem conexão com o servidor. Tente de novo.");
    } finally {
      setBaixando(false);
    }
  }

  const empresas = [{ value: "", label: "As duas empresas", icon: <Building2 /> }, ...(["plugga", "waze"] as const).map((v) => ({ value: v, label: ROTULO_DA_EMPRESA[v], icon: <Building2 /> }))];
  return <Dialog title="Baixar comprovantes" icon={<Download size={20} />} size="estreita" onClose={aoFechar} cancelText="Voltar"
    description="Os comprovantes do período num arquivo .zip, com o nome padronizado (dia · código · favorecido · valor), para a contabilidade."
    footer={<Button type="submit" form="form-baixar-comprovantes" icon={<Download size={16} />} disabled={baixando}>{baixando ? "Montando o .zip…" : "Baixar .zip"}</Button>}>
    <form id="form-baixar-comprovantes" className="ui-dialog-form" onSubmit={(e) => void baixar(e)} noValidate>
      {erro ? <Alert tone="danger" title={`Erro: ${erro}`} /> : null}
      <CampoDeMenu label="Empresa" options={empresas} value={empresa} icon={<Building2 />} onChange={(v) => setEmpresa(v as CompanyKey | "")} />
      <FiltroDePeriodo variante="campo" semTodoOPeriodo atalhos={meses} atalho={escolha.atalho || meses[0]!.value} intervalo={escolha.intervalo} dica="Pelo dia do pagamento ou do recebimento." aoMudar={setEscolha} />
      {tipos.length > 1 ? <CampoDeMenu label="Quais" options={tipos.map((t) => ({ value: t.value, label: t.label, icon: <Receipt /> }))} value={tipo} icon={<Receipt />} onChange={(v) => setTipo(v as TipoDoZip)} /> : null}
      <p className={styles.notaDosAnexos}>Os arquivos já estão guardados nos lançamentos; o .zip só junta os atuais do período, até 500.</p>
    </form>
  </Dialog>;
}

"use client";

import type { CompanyKey, ContaCorrente } from "@plugga/shared";
import { Banknote, Check, FileText, Pencil, Plus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { camposDaConta, corpoDaConta, saldoDigitado, saldoParaDigitar, type CamposDaConta, type ErrosDe } from "../../../lib/cadastros-do-financeiro";
import { enviar } from "../../../lib/clientes";
import { hojeEmManaus, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import estilos from "./configuracoes.module.css";
import { CampoDeBanco, CartoesDeEmpresa, Chave, Icone, ICONE_DA_EMPRESA, Travado } from "./pecas";

/** Nova conta e Editar conta (Figma 08C e 08E). A empresa não muda depois. */
export function ContaJanela({ conta, empresa, aoFechar, aoSalvar }: {
  conta?: ContaCorrente | undefined; empresa: CompanyKey | null; aoFechar: () => void; aoSalvar: (salva: ContaCorrente, aviso: string) => void;
}) {
  const id = useId();
  const [campos, setCampos] = useState<CamposDaConta>(() => camposDaConta(conta, empresa));
  const [erros, setErros] = useState<ErrosDe<CamposDaConta>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (parcial: Partial<CamposDaConta>) => {
    setCampos((c) => ({ ...c, ...parcial }));
    setErros((e) => ({ ...e, ...Object.fromEntries(Object.keys(parcial).map((k) => [k, undefined])) }));
  };

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const r = corpoDaConta(campos, hojeEmManaus(), conta);
    if (!r.ok) { setErros(r.erros); return; }
    if (conta && Object.keys(r.corpo).length === 0) { aoFechar(); return; }
    setEnviando(true); setFalha(null);
    const resposta = conta
      ? await enviar<ContaCorrente>(`/api/financeiro/contas-correntes/${conta.id}`, "PATCH", r.corpo)
      : await enviar<ContaCorrente>("/api/financeiro/contas-correntes", "POST", r.corpo);
    setEnviando(false);
    if (resposta.ok) { aoSalvar(resposta.dados, conta ? `${resposta.dados.nome} atualizada.` : `${resposta.dados.nome} cadastrada.`); return; }
    setErros(Object.fromEntries(Object.entries(resposta.erro.porCampo).filter(([k]) => k in campos)));
    setFalha(resposta.erro.mensagem);
  }

  return <ModalPadrao titulo={conta ? "Editar conta" : "Nova conta"} subtitulo={conta ? `${conta.nome} · ${ROTULO_DA_EMPRESA[conta.empresa]}` : "Cadastre uma conta bancária da empresa"}
    icone={conta ? Pencil : Banknote} aoFechar={aoFechar} saidaAnimada={false} onSubmit={salvar} rodapeCheioNoMobile className={estilos.janela}
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}><Icone de={conta ? Check : Plus} traco={1.4} />{enviando ? "Salvando…" : conta ? "Salvar alterações" : "Cadastrar conta"}</button>
    </>}>
    {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert">{falha}</div> : null}
    {conta
      ? <Travado itens={[{ rotulo: "Empresa", valor: <><Icone de={ICONE_DA_EMPRESA[conta.empresa]} />{ROTULO_DA_EMPRESA[conta.empresa]}</> }]} />
      : <>
        <CartoesDeEmpresa valor={campos.empresa} aoMudar={(v) => mudar({ empresa: v })} />
        {erros.empresa ? <span className={m.erro} role="alert">{erros.empresa}</span> : null}
      </>}
    <div className={estilos.duas}>
      <CampoDeTexto id={`${id}-nome`} rotulo="Nome da conta" icone={FileText} maxLength={120} autoComplete="off" value={campos.nome} erro={erros.nome} onChange={(e) => mudar({ nome: e.target.value })} />
      <CampoDeBanco valor={campos.banco} erro={erros.banco} aoMudar={(banco) => mudar({ banco })} />
    </div>
    <div className={estilos.faixaDoSaldo}>
      <label htmlFor={`${id}-saldo`}>Saldo inicial</label>
      <div className={`${m.caixa} ${estilos.caixaDoSaldo}`} data-erro={erros.saldoInicial ? "true" : undefined}>
        <span>R$</span>
        <input id={`${id}-saldo`} inputMode="decimal" placeholder="0,00" maxLength={20} autoComplete="off" value={campos.saldoInicial} aria-invalid={erros.saldoInicial ? true : undefined}
          onChange={(e) => mudar({ saldoInicial: e.target.value.replace(/[^\d.,\-−]/g, "") })}
          onBlur={() => { const v = saldoDigitado(campos.saldoInicial); if (v) mudar({ saldoInicial: saldoParaDigitar(v) }); }} />
      </div>
      {erros.saldoInicial ? <span className={m.erro} role="alert">{erros.saldoInicial}</span> : null}
    </div>
    {conta ? <Chave titulo="Conta ativa" nota="Inativa, sai dos menus; os lançamentos continuam" ligada={campos.ativa} aoMudar={(ativa) => mudar({ ativa })} /> : null}
  </ModalPadrao>;
}

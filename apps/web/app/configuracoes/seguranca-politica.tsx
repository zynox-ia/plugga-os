"use client";

import type { GrupoDaPolitica, PoliticaDeDuasEtapas, SegurancaDaConta } from "@plugga/shared";
import { Check, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import { useState, type FormEvent } from "react";

import { gravarPolitica } from "../lib/seguranca";
import { Aviso, Cartao, IconeDoBotao } from "./pecas";
import pecas from "./pecas.module.css";
import estilos from "./seguranca.module.css";

const GRUPOS: { id: GrupoDaPolitica; nome: string; icone: LucideIcon }[] = [
  { id: "administradores", nome: "Administradores", icone: ShieldCheck },
  { id: "comercial", nome: "Equipe comercial", icone: Users },
];
const situacao = (obrigatorio: boolean) => (obrigatorio ? "Segundo fator exigido" : "Adoção em andamento");

/** Cartão petróleo da coluna lateral (Figma 254:301500). "Ver regras" só para quem pode mudar a política. */
export function AcessoDaEquipe({ politica, aoVerRegras }: { politica: PoliticaDeDuasEtapas; aoVerRegras?: () => void }) {
  return (
    <section className={`${pecas.escuro} plg-cartao`} aria-label="Acesso da equipe">
      <div className={pecas.escuroTopo}>
        <h2>Acesso da equipe</h2>
        {aoVerRegras ? <button type="button" className={estilos.verRegras} onClick={aoVerRegras}>Ver regras</button> : null}
      </div>
      <p className={estilos.escuroNota}>Política de autenticação</p>
      <ul className={pecas.escuroLista}>
        {GRUPOS.map(({ id, nome, icone: Icone }) => (
          <li key={id} className={estilos.grupoEscuro}>
            <Icone size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <div><strong>{nome}</strong><small>{situacao(politica[id])}</small></div>
            <span data-obrigatorio={politica[id] || undefined}>{politica[id] ? "Obrigatório" : "Opcional"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Política da equipe (Figma 259:311727). Obrigatório vale na hora: quem não ativou só abre a própria Segurança. */
export function PoliticaDaEquipe({ politica, aoCancelar, aoSalvar }: { politica: PoliticaDeDuasEtapas; aoCancelar: () => void; aoSalvar: (conta: SegurancaDaConta) => void }) {
  const [rascunho, setRascunho] = useState(politica);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const passaAExigir = GRUPOS.some(({ id }) => rascunho[id] && !politica[id]);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    try {
      aoSalvar(await gravarPolitica(rascunho));
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={salvar} noValidate>
      <Cartao icone={Users} titulo="Política da equipe" descricao="Defina quem precisa usar duas etapas para entrar" className={estilos.emEtapas}>
        <div className={`${estilos.caixa} ${estilos.grupos}`}>
          {GRUPOS.map(({ id, nome, icone: Icone }) => (
            <div key={id} className={estilos.grupo}>
              <div className={estilos.grupoTexto}>
                <span className={estilos.topoIcone} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
                <div><strong>{nome}</strong><small>{situacao(rascunho[id])}</small></div>
              </div>
              <div className={estilos.seletor} role="radiogroup" aria-label={nome}>
                {[true, false].map((obrigatorio) => (
                  <label key={String(obrigatorio)}><input type="radio" name={id} checked={rascunho[id] === obrigatorio} disabled={ocupado} onChange={() => setRascunho({ ...rascunho, [id]: obrigatorio })} />{obrigatorio ? "Obrigatório" : "Opcional"}</label>
                ))}
              </div>
            </div>
          ))}
        </div>
        {erro ? <Aviso tom="erro" titulo={erro} /> : passaAExigir ? <Aviso tom="atencao" titulo="Vale assim que você salvar">Quem ainda não ativou as duas etapas só consegue abrir a própria tela de Segurança até ativar.</Aviso> : null}
        <div className={estilos.rodape}>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoCancelar}>Cancelar</button>
          <button type="submit" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado}><IconeDoBotao icone={Check} ocupado={ocupado} />Salvar política</button>
        </div>
      </Cartao>
    </form>
  );
}

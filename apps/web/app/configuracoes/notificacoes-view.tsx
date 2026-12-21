"use client";

import { formatarTelefone, type CategoriaDeNotificacao, type EscolhaDeNotificacao, type PreferenciasDeNotificacao } from "@plugga/shared";
import { Bell, CircleAlert, CircleCheck, Clock, HardHat, History, Info, ListChecks, Mail, Package, PlugZap, Save, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { PainelDeEntrada } from "../components/entrada";
import { WhatsAppIcon } from "../components/ui/whatsapp-icon";
import { gravarPreferencias, lerPreferencias, mudou, resumoDasMudancas, type CanalEscolhido } from "../lib/notificacoes";
import { Notificacao, type DadosDaNotificacao } from "./notificacao";
import estilos from "./notificacoes.module.css";
import { Cartao, IconeDoBotao, Selo } from "./pecas";
import pecas from "./pecas.module.css";

const traco = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const AVISOS: Record<CategoriaDeNotificacao, { titulo: string; descricao: string; icone: LucideIcon }> = {
  aprovacoes: { titulo: "Aprovações pendentes", descricao: "Compras e contas a pagar aguardando sua decisão", icone: CircleCheck },
  tarefas: { titulo: "Tarefas atrasadas", descricao: "Tarefas suas ou da equipe que passaram do prazo", icone: Clock },
  ordens_de_servico: { titulo: "Ordens de serviço", descricao: "Novas OS, atrasos e conclusões em campo", icone: HardHat },
  compras: { titulo: "Compras", descricao: "Pedidos vencidos e aprovações de compra", icone: Package },
  integracoes: { titulo: "Integrações e automações", descricao: "Conexões alteradas e rotinas que falham ou terminam", icone: PlugZap },
};
const CANAIS: readonly { canal: CanalEscolhido; rotulo: string }[] = [{ canal: "sistema", rotulo: "No sistema" }, { canal: "email", rotulo: "E-mail" }];

/** Configurações → Notificações (Figma 03A 261:313479 e 261:313584; 03B 261:314610 a 261:317047). */
export function NotificacoesView({ aoAdicionarCelular }: { aoAdicionarCelular: () => void }) {
  const [dados, setDados] = useState<PreferenciasDeNotificacao | null>(null);
  const [falhaAoLer, setFalhaAoLer] = useState<string | null>(null);
  const [leitura, setLeitura] = useState(0);
  const [escolhas, setEscolhas] = useState<readonly EscolhaDeNotificacao[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [notificacao, setNotificacao] = useState<DadosDaNotificacao | null>(null);
  const fecharNotificacao = useCallback(() => setNotificacao(null), []);

  useEffect(() => {
    let ativo = true;
    lerPreferencias().then(
      (lidas) => { if (ativo) { setDados(lidas); setEscolhas(lidas.escolhas); setFalhaAoLer(null); } },
      (falha: Error) => { if (ativo) setFalhaAoLer(falha.message); },
    );
    return () => { ativo = false; };
  }, [leitura]);

  if (!dados) {
    return (
      <section className={pecas.cartao} aria-label="Notificações">
        <p className={pecas.estado} role={falhaAoLer ? "alert" : "status"}>{falhaAoLer ?? "Carregando notificações…"}</p>
        {falhaAoLer ? <div><button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={() => setLeitura((n) => n + 1)}>Tentar de novo</button></div> : null}
      </section>
    );
  }

  const { total, frase } = resumoDasMudancas(dados.escolhas, escolhas);
  const { email, celular } = dados.canais;

  function escolher(categoria: CategoriaDeNotificacao, canal: CanalEscolhido, ligado: boolean) {
    setErro(null);
    setNotificacao(null);
    setEscolhas((atuais) => atuais.map((item) => (item.categoria === categoria ? { ...item, [canal]: ligado } : item)));
  }

  async function salvar() {
    setSalvando(true);
    setErro(null);
    try {
      const gravadas = await gravarPreferencias(escolhas);
      setDados(gravadas);
      setEscolhas(gravadas.escolhas);
      setNotificacao({ titulo: "Preferências salvas", texto: "Os avisos chegam pelos canais escolhidos." });
    } catch (falha) {
      setErro((falha as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  // Os dados chegam depois que a aba abriu: a entrada dos cartões é a deles, quando aparecem.
  return (
    <PainelDeEntrada>
    <div className={estilos.pagina}>
      <Cartao icone={Bell} titulo="Canais" descricao="Onde você recebe os avisos da Plugga">
        <ul className={estilos.canais}>
          <Canal icone={<Bell {...traco} size={16} />} nome="No sistema" detalhe="Sino no topo de todas as telas" selo={<Selo tom="ativo">Sempre ativo</Selo>} />
          <Canal icone={<Mail {...traco} size={16} />} nome="E-mail" detalhe={email.endereco} selo={email.ativo ? <Selo tom="ativo">Ativo</Selo> : <Selo>Não configurado</Selo>} />
          <Canal icone={<WhatsAppIcon />} apagado nome="WhatsApp" detalhe={celular ? `${formatarTelefone(celular)} · envio ainda não disponível` : "Nenhum número cadastrado"} selo={<Selo>Indisponível</Selo>}
            acao={celular ? null : <button type="button" onClick={aoAdicionarCelular}>Adicionar celular</button>} />
        </ul>
      </Cartao>

      <Cartao icone={ListChecks} titulo="O que avisar" descricao="Escolha por qual canal cada tipo de aviso chega">
        {escolhas.length === 0 ? <p className={pecas.estado}>Nenhum aviso chega para o seu acesso por enquanto.</p> : (
          <div className={estilos.tabela} role="table" aria-label="Avisos por canal">
            <div className={estilos.titulos} role="row">
              {["Aviso", "No sistema", "E-mail", "WhatsApp"].map((titulo) => <span key={titulo} role="columnheader">{titulo}</span>)}
            </div>
            {escolhas.map((item) => {
              const { titulo, descricao, icone: Icone } = AVISOS[item.categoria];
              return (
                <div key={item.categoria} className={estilos.linha} role="row">
                  <div className={estilos.aviso} role="cell">
                    <span aria-hidden="true"><Icone {...traco} size={16} /></span>
                    <div><strong>{titulo}</strong><small>{descricao}</small></div>
                  </div>
                  {CANAIS.map(({ canal, rotulo }) => (
                    <span key={canal} role="cell">
                      <label className={estilos.escolha} data-mudou={mudou(dados.escolhas, item, canal) || undefined}>
                        <input type="checkbox" checked={item[canal]} disabled={salvando} aria-label={`${titulo}, ${rotulo.toLowerCase()}`} onChange={(evento) => escolher(item.categoria, canal, evento.target.checked)} />
                        <span aria-hidden="true">{rotulo}</span>
                      </label>
                    </span>
                  ))}
                  <span role="cell">
                    <label className={estilos.escolha} data-apagada=""><input type="checkbox" disabled aria-label={`${titulo}, WhatsApp indisponível`} /><span aria-hidden="true">WhatsApp</span></label>
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {total > 0 ? (
          <div className={estilos.barra} data-tom={erro ? "erro" : undefined} role={erro ? "alert" : "status"}>
            {erro ? <CircleAlert {...traco} size={16} /> : <Info {...traco} size={16} />}
            <div><strong>{erro ? "Não foi possível salvar" : `${total} ${total === 1 ? "alteração não salva" : "alterações não salvas"}`}</strong><span>{erro ?? frase}</span></div>
            <div>
              <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={salvando} onClick={() => { setErro(null); setEscolhas(dados.escolhas); }}><IconeDoBotao icone={X} />Descartar</button>
              <button type="button" className={`${pecas.botao} ${pecas.primario}`} disabled={salvando} onClick={() => void salvar()}><IconeDoBotao icone={erro ? History : Save} ocupado={salvando} />{erro ? "Tentar novamente" : "Salvar preferências"}</button>
            </div>
          </div>
        ) : null}
      </Cartao>
      <Notificacao dados={notificacao} aoFechar={fecharNotificacao} />
    </div>
    </PainelDeEntrada>
  );
}

function Canal({ icone, nome, detalhe, selo, acao, apagado = false }: { icone: ReactNode; nome: string; detalhe: string; selo: ReactNode; acao?: ReactNode; apagado?: boolean }) {
  return (
    <li>
      <div><span className={estilos.icone} data-apagado={apagado || undefined} aria-hidden="true">{icone}</span>{selo}</div>
      <div><div><strong>{nome}</strong>{acao}</div><span title={detalhe}>{detalhe}</span></div>
    </li>
  );
}

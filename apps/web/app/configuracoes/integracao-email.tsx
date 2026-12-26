"use client";

import { Mail } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { EstadoDoProvedorDeEmailComCofre } from "@plugga/shared";

import { Button, TextField } from "../components/ui";
import { formatarDataHora } from "../lib/format";
import { soNoPrimeiroClique } from "../lib/equipe";
import { NOME_DO_PROVEDOR, provedorEmUso, textoAoDesconectar, type ProvedorDeEmail } from "../lib/provedor-de-email";
import { detalheDoErro } from "./integracao-api";
import { AvisosDaIntegracao, CartaoDeIntegracao, type JanelaDaIntegracao, type SeloDaIntegracao } from "./integracao-cartao";
import styles from "./integracoes.module.css";

type Vista = "gerenciar" | "conectar" | "teste" | "desconectar";

const DESCRICAO = "E-mails do sistema: convite de acesso e redefinição de senha.";

/** Os textos que só o Brevo mostra sob os campos da conexão. */
const DICAS: Partial<Record<ProvedorDeEmail, { chave: string; remetente: string }>> = {
  brevo: { chave: "Gerada no painel do Brevo, em SMTP e API.", remetente: "Precisa estar validado como remetente no Brevo." },
};

/**
 * O estado de um provedor. A chave é escrita-apenas: nunca volta do servidor,
 * só os quatro últimos caracteres.
 */
function useProvedor(provedor: ProvedorDeEmail) {
  const [estado, setEstado] = useState<EstadoDoProvedorDeEmailComCofre | null>(null);
  const [falhaAoLer, setFalhaAoLer] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const nome = NOME_DO_PROVEDOR[provedor];
    try {
      const resposta = await fetch(`/api/email/${provedor}`, { cache: "no-store" });
      if (!resposta.ok) throw new Error(await detalheDoErro(resposta, `não foi possível ler o estado do ${nome}`));
      const lido = (await resposta.json()) as EstadoDoProvedorDeEmailComCofre;
      setEstado(lido);
      setFalhaAoLer(null);
      return lido;
    } catch (falha) {
      setFalhaAoLer(falha instanceof Error ? falha.message : `falha ao consultar o ${nome}`);
      return null;
    }
  }, [provedor]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  return { estado, falhaAoLer, carregar };
}

/**
 * Os dois provedores de e-mail do sistema, lado a lado. Ficam no mesmo
 * componente porque só um envia: cada cartão precisa do estado do outro para
 * dizer qual está em uso.
 */
export function CartoesDeEmail() {
  const resend = useProvedor("resend");
  const brevo = useProvedor("brevo");
  const estados = { resend: resend.estado, brevo: brevo.estado };
  return (
    <>
      <CartaoDeEmail provedor="resend" leitura={resend} estados={estados} />
      <CartaoDeEmail provedor="brevo" leitura={brevo} estados={estados} />
    </>
  );
}

function CartaoDeEmail({ provedor, leitura, estados }: {
  provedor: ProvedorDeEmail;
  leitura: ReturnType<typeof useProvedor>;
  estados: Record<ProvedorDeEmail, EstadoDoProvedorDeEmailComCofre | null>;
}) {
  const nome = NOME_DO_PROVEDOR[provedor];
  const dicas = DICAS[provedor];
  const { estado, falhaAoLer, carregar } = leitura;
  const [aberta, setAberta] = useState(false);
  const [vista, setVista] = useState<Vista>("gerenciar");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [chave, setChave] = useState("");
  const [remetenteNome, setRemetenteNome] = useState("");
  const [remetenteEmail, setRemetenteEmail] = useState("");
  const [destinatario, setDestinatario] = useState("");

  const emUso = provedorEmUso(estados);
  const ambos = Boolean(estados.resend?.conectado && estados.brevo?.conectado);

  function ir(proxima: Vista) {
    setErro(null);
    setAviso(null);
    setChave("");
    if (proxima === "conectar") {
      setRemetenteNome(estado?.remetente?.nome ?? "");
      setRemetenteEmail(estado?.remetente?.email ?? "");
    }
    setVista(proxima);
    setAberta(true);
  }

  function fechar() {
    setChave("");
    setErro(null);
    setAviso(null);
    setAberta(false);
  }

  async function enviar(chamada: () => Promise<Response>, padrao: string): Promise<Response | null> {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await chamada();
      if (!resposta.ok) throw new Error(await detalheDoErro(resposta, padrao));
      return resposta;
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : padrao);
      return null;
    } finally {
      setOcupado(false);
    }
  }

  async function conectar(evento: FormEvent) {
    evento.preventDefault();
    const resposta = await enviar(
      () => fetch(`/api/email/${provedor}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chave, remetenteNome, remetenteEmail }),
      }),
      `não foi possível conectar o ${nome}`,
    );
    // A chave sai da tela antes de qualquer outra coisa.
    setChave("");
    if (!resposta) return;
    const lido = await carregar();
    setVista("gerenciar");
    const passaPor = provedorEmUso({ ...estados, [provedor]: lido });
    setAviso(passaPor && passaPor !== provedor
      ? `${nome} conectado. Os e-mails do sistema continuam saindo pelo ${NOME_DO_PROVEDOR[passaPor]}.`
      : `${nome} conectado. Os próximos e-mails do sistema saem por ele.`);
  }

  async function testar(evento: FormEvent) {
    evento.preventDefault();
    const resposta = await enviar(
      () => fetch(`/api/email/${provedor}/teste`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ destinatario }),
      }),
      "não foi possível enviar o e-mail de teste",
    );
    if (!resposta) return;
    setVista("gerenciar");
    setAviso(`E-mail de teste enviado para ${destinatario}.`);
  }

  async function desconectar() {
    const resposta = await enviar(() => fetch(`/api/email/${provedor}`, { method: "DELETE" }), `não foi possível desconectar o ${nome}`);
    if (!resposta) return;
    await carregar();
    fechar();
  }

  const selo: SeloDaIntegracao = !estado
    ? { tom: "neutral", texto: "Consultando" }
    : estado.origem === "cofre_ilegivel"
      ? { tom: "warning", texto: "Requer atenção" }
      : !estado.conectado
        ? { tom: "neutral", texto: "Não conectado" }
        : ambos && emUso
          ? emUso === provedor ? { tom: "success", texto: "Em uso" } : { tom: "neutral", texto: "Reserva" }
          : { tom: "success", texto: "Conectado" };

  const resumo = !estado
    ? "Consultando o estado…"
    : estado.conectado && estado.remetente
      ? `Remetente: ${estado.remetente.email}`
      : "Nenhum remetente conectado";

  const avisos = (
    <AvisosDaIntegracao
      falhaAoLer={falhaAoLer}
      aviso={aviso}
      erro={erro}
      cofreConfigurado={estado?.cofreConfigurado}
      ilegivel={estado?.origem === "cofre_ilegivel" ? { titulo: "A configuração guardada não pode mais ser lida", texto: "A chave-mestra do cofre mudou. Conecte de novo para gravar a chave." } : null}
    />
  );

  const doCofre = estado?.origem === "cofre" || estado?.origem === "cofre_ilegivel";
  let janela: JanelaDaIntegracao | null = null;
  if (aberta && vista === "gerenciar") {
    janela = {
      titulo: nome,
      descricao: DESCRICAO,
      aoFechar: fechar,
      conteudo: (
        <>
          {avisos}
          {estado?.conectado && estado.remetente ? (
            <dl className={styles.detalhes}>
              {ambos && emUso ? <div><dt>Envio</dt><dd>{emUso === provedor ? "Em uso" : `Saindo pelo ${NOME_DO_PROVEDOR[emUso]}`}</dd></div> : null}
              <div><dt>Remetente</dt><dd>{estado.remetente.nome} &lt;{estado.remetente.email}&gt;</dd></div>
              {estado.mascara ? <div><dt>Chave da API</dt><dd>{estado.mascara}</dd></div> : null}
              {estado.atualizadoEm ? <div><dt>Atualizado em</dt><dd>{formatarDataHora(estado.atualizadoEm)}</dd></div> : null}
              {estado.origem === "ambiente" ? <div><dt>Origem</dt><dd>Ambiente do servidor</dd></div> : null}
            </dl>
          ) : null}
          {estado?.origem === "ambiente" ? (
            <p className={styles.nota}>Configurado pelo ambiente do servidor. Conectar pela tela passa a valer no lugar dele, sem reiniciar nada.</p>
          ) : null}
          {estado?.conectado ? <Button variant="secondary" onClick={() => ir("teste")}>Enviar e-mail de teste</Button> : null}
        </>
      ),
      // Só duas ações no rodapé: com o teste junto, elas não cabem na janela estreita.
      rodape: (
        <>
          {doCofre ? <Button variant="danger" onClick={() => ir("desconectar")}>Desconectar</Button> : null}
          <Button onClick={() => ir("conectar")}>{estado?.origem === "cofre" ? "Editar conexão" : "Conectar pela tela"}</Button>
        </>
      ),
    };
  } else if (aberta && vista === "conectar") {
    janela = {
      titulo: estado?.origem === "cofre" ? `Editar a conexão do ${nome}` : `Conectar o ${nome}`,
      descricao: "A chave fica guardada cifrada no cofre da plataforma e não é exibida depois de salva.",
      textoFechar: "Cancelar",
      aoFechar: fechar,
      rodape: <Button type="submit" form={`form-${provedor}`} loading={ocupado}>Salvar conexão</Button>,
      conteudo: (
        <form id={`form-${provedor}`} className={styles.formulario} onSubmit={conectar}>
          {avisos}
          <TextField
            label="Chave da API"
            hint={estado?.origem === "cofre" ? "Cole a chave de novo para salvar as alterações." : dicas?.chave}
            type="password"
            autoComplete="off"
            spellCheck={false}
            required
            value={chave}
            onChange={(e) => setChave(e.target.value)}
          />
          <TextField label="Nome do remetente" required value={remetenteNome} onChange={(e) => setRemetenteNome(e.target.value)} />
          <TextField
            label="E-mail do remetente"
            hint={dicas?.remetente}
            type="email"
            required
            value={remetenteEmail}
            onChange={(e) => setRemetenteEmail(e.target.value)}
          />
        </form>
      ),
    };
  } else if (aberta && vista === "teste") {
    janela = {
      titulo: "Enviar e-mail de teste",
      // O teste usa o provedor deste cartão, mesmo quando é o outro que está enviando.
      descricao: `Usa a conexão do ${nome} para confirmar que o envio funciona.`,
      textoFechar: "Cancelar",
      aoFechar: fechar,
      rodape: <Button type="submit" form={`form-${provedor}-teste`} loading={ocupado}>Enviar teste</Button>,
      conteudo: (
        <form id={`form-${provedor}-teste`} className={styles.formulario} onSubmit={testar}>
          {avisos}
          <TextField label="Enviar para" type="email" required value={destinatario} onChange={(e) => setDestinatario(e.target.value)} />
        </form>
      ),
    };
  } else if (aberta && vista === "desconectar") {
    janela = {
      titulo: `Desconectar o ${nome}?`,
      descricao: textoAoDesconectar(provedor, estados),
      perigo: true,
      textoFechar: "Cancelar",
      aoFechar: fechar,
      rodape: <Button variant="danger" onClick={soNoPrimeiroClique(desconectar)} loading={ocupado}>Desconectar</Button>,
      conteudo: avisos,
    };
  }

  return (
    <CartaoDeIntegracao
      nome={nome}
      Icone={Mail}
      descricao={DESCRICAO}
      selo={selo}
      resumo={resumo}
      acao={{ rotulo: estado?.conectado ? "Gerenciar" : "Conectar", destaque: !estado?.conectado, desabilitada: !estado, aoClicar: () => ir(estado?.conectado ? "gerenciar" : "conectar") }}
      janela={janela}
    />
  );
}

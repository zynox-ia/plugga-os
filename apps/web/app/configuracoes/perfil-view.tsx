"use client";

import { formatarTelefone, papelDoAcesso, type Perfil } from "@plugga/shared";
import { BriefcaseBusiness, Building, Check, CircleCheck, Clock, Globe, LoaderCircle, Mail, Pencil, Smartphone, Upload, User, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";

import { PainelDeEntrada } from "../components/entrada";
import { mascaraTelefone } from "../components/clientes/base/mascaras";
import { CampoDeSelecao } from "../components/clientes/base/modal-padrao";
import { fusoDetectado, rotuloDoFuso } from "../lib/fuso";
import { ROTULO_DO_PAPEL } from "../lib/organizacao";
import {
  corpoDoPerfil,
  fotoDoPerfil,
  FUSO_AUTOMATICO,
  gravarFoto,
  gravarPerfil,
  itensDoPerfil,
  lerPerfil,
  opcoesDeFuso,
  prepararFoto,
  problemasDoPerfil,
  type CampoDoPerfil,
  type RascunhoDoPerfil,
} from "../lib/perfil";
import { useSessionUser } from "../lib/use-session-user";
import pecas from "./pecas.module.css";
import estilos from "./perfil.module.css";
import { SecaoDeConfiguracao } from "./secao";

/** `undefined`: a foto não mudou; `null`: vai ser removida. */
type FotoNova = { blob: Blob; endereco: string } | null | undefined;

const icone = (Icone: LucideIcon, tamanho: number) => <Icone size={tamanho} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />;

const rascunhoDe = (perfil: Perfil): RascunhoDoPerfil => ({ name: perfil.name, celular: perfil.celular ? formatarTelefone(perfil.celular) : "", cargo: perfil.cargo ?? "", fusoHorario: perfil.fusoHorario });

/** Perfil (Figma 01A: 251:297443 e 253:299249 desktop, 251:297493 e 253:299363 mobile). O e-mail é o login e não se troca aqui. */
export function PerfilView({ campoInicial = null }: { /** Abre já editando, com o foco neste campo. */ campoInicial?: CampoDoPerfil | null }) {
  const { usuario, recarregar } = useSessionUser();
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [falhaAoLer, setFalhaAoLer] = useState<string | null>(null);
  const [leitura, setLeitura] = useState(0);
  const [rascunho, setRascunho] = useState<RascunhoDoPerfil | null>(null);
  const [foto, setFoto] = useState<FotoNova>(undefined);
  const [arrastando, setArrastando] = useState(false);
  const [tentou, setTentou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);
  const formulario = useId();
  const arquivo = useRef<HTMLInputElement>(null);
  const botaoEditar = useRef<HTMLButtonElement>(null);
  const focoInicial = useRef<CampoDoPerfil>("name");

  useEffect(() => {
    let ativo = true;
    lerPerfil().then(
      (dados) => {
        if (!ativo) return;
        setPerfil(dados);
        setFalhaAoLer(null);
        if (campoInicial) { focoInicial.current = campoInicial; setRascunho(rascunhoDe(dados)); }
      },
      (falha: Error) => { if (ativo) setFalhaAoLer(falha.message); },
    );
    return () => { ativo = false; };
  }, [leitura, campoInicial]);

  const enderecoLocal = foto?.endereco;
  useEffect(() => () => { if (enderecoLocal) URL.revokeObjectURL(enderecoLocal); }, [enderecoLocal]);

  const editando = rascunho !== null;
  useEffect(() => { if (editando) document.getElementById(`${formulario}-${focoInicial.current}`)?.focus(); }, [editando, formulario]);

  if (!usuario) return null;
  if (!perfil) {
    return (
      <section className={pecas.cartao} aria-label="Perfil">
        <p className={pecas.estado} role={falhaAoLer ? "alert" : "status"}>{falhaAoLer ?? "Carregando perfil…"}</p>
        {falhaAoLer ? <div><button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={() => setLeitura((n) => n + 1)}>Tentar de novo</button></div> : null}
      </section>
    );
  }

  const papel = ROTULO_DO_PAPEL[papelDoAcesso(usuario.acesso)];
  const detectado = fusoDetectado();
  const problemas = rascunho && tentou ? problemasDoPerfil(rascunho) : {};
  const fotoAtual = foto === undefined ? (perfil.fotoEm ? fotoDoPerfil(perfil.fotoEm) : null) : foto?.endereco ?? null;
  const itens = itensDoPerfil(perfil);
  const feitos = itens.filter((item) => item.feito).length;

  function editar(atual: Perfil, campo: CampoDoPerfil = "name") {
    if (editando) { document.getElementById(`${formulario}-${campo}`)?.focus(); return; }
    focoInicial.current = campo;
    setErro(null);
    setSalvo(false);
    setTentou(false);
    setRascunho(rascunhoDe(atual));
  }

  function sair() {
    setRascunho(null);
    setFoto(undefined);
    setErro(null);
    requestAnimationFrame(() => botaoEditar.current?.focus());
  }

  const mudar = (parte: Partial<RascunhoDoPerfil>) => setRascunho((atual) => atual && { ...atual, ...parte });

  async function escolherFoto(escolhida: File | undefined) {
    if (!escolhida || salvando) return;
    setErro(null);
    try {
      const blob = await prepararFoto(escolhida);
      setFoto({ blob, endereco: URL.createObjectURL(blob) });
    } catch (falha) {
      setErro((falha as Error).message);
    }
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (!rascunho || salvando) return;
    setTentou(true);
    const [primeiro] = Object.keys(problemasDoPerfil(rascunho));
    if (primeiro) { document.getElementById(`${formulario}-${primeiro}`)?.focus(); return; }
    setSalvando(true);
    setErro(null);
    try {
      let gravado = await gravarPerfil(corpoDoPerfil(rascunho));
      // Guarda já o que foi salvo: se a foto falhar, os campos não voltam ao valor antigo.
      setPerfil(gravado);
      if (foto || (foto === null && gravado.fotoEm)) gravado = await gravarFoto(foto?.blob ?? null);
      setPerfil(gravado);
      setSalvo(true);
      sair();
    } catch (falha) {
      setErro((falha as Error).message);
    } finally {
      setSalvando(false);
      recarregar();
    }
  }

  const soltar = {
    onDragOver: (evento: DragEvent) => { evento.preventDefault(); setArrastando(true); },
    onDragLeave: () => setArrastando(false),
    onDrop: (evento: DragEvent) => { evento.preventDefault(); setArrastando(false); void escolherFoto(evento.dataTransfer.files[0]); },
  };

  // Os dados chegam depois que a aba abriu: a entrada dos cartões é a deles, quando aparecem.
  return (
    <PainelDeEntrada>
    <form className={`${pecas.grade} ${estilos.tela}`} data-editando={editando || undefined} noValidate onSubmit={salvar} aria-label="Perfil" aria-busy={salvando}>
      <div className={pecas.coluna}>
        <section className={`${pecas.cartao} ${estilos.identificacao} plg-cartao`} aria-label="Identificação e contato">
          <p className={pecas.soLeitor} role="status">{salvo ? "Perfil atualizado." : ""}</p>
          <div className={estilos.pessoa}>
            {editando ? (
              <div className={estilos.fotoEditavel}>
                <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/webp" className={pecas.soLeitor} tabIndex={-1} aria-label="Arquivo da foto"
                  onChange={(evento) => { void escolherFoto(evento.target.files?.[0]); evento.target.value = ""; }} />
                <button type="button" className={`${estilos.foto} ${fotoAtual ? estilos.comImagem : estilos.soltar}`} data-arrastando={arrastando || undefined} disabled={salvando}
                  aria-label={fotoAtual ? "Trocar a foto" : "Enviar uma foto"} onClick={() => arquivo.current?.click()} {...soltar}>
                  {fotoAtual ? <img src={fotoAtual} alt="" /> : icone(Upload, 22)}
                </button>
                {fotoAtual ? (
                  <button type="button" className={estilos.removerFoto} aria-label="Remover a foto" disabled={salvando} onClick={() => setFoto(null)}>
                    <X size={10} strokeWidth={1.25} absoluteStrokeWidth aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ) : (
              <span className={`${estilos.foto} ${fotoAtual ? estilos.comImagem : ""}`}>{fotoAtual ? <img src={fotoAtual} alt={`Foto de ${perfil.name}`} /> : icone(User, 28)}</span>
            )}
            <div className={estilos.dados}>
              <h2 className={estilos.nome} title={perfil.name}>{perfil.name}</h2>
              <div className={estilos.contato}>
                {icone(Mail, 14)}
                <span className={estilos.email} title={perfil.email}>{perfil.email}</span>
                {perfil.cargo ? <span className={estilos.chipFuncao}><i aria-hidden="true" /><span>{perfil.cargo}</span></span> : null}
              </div>
              {editando ? (
                <p className={estilos.legendaFoto}>
                  <span className={pecas.soDesktop}>{fotoAtual ? "Arraste outra foto para substituir" : "Arraste uma foto para o quadro ou clique para enviar"}</span>
                  <span className={pecas.soMobile}>{fotoAtual ? "Toque na foto para trocar" : "Toque no quadro para enviar uma foto"}</span>
                </p>
              ) : null}
            </div>
          </div>
          {editando ? (
            <div className={estilos.acoes}>
              <button type="button" className={`${pecas.botao} ${pecas.secundario}`} aria-label="Cancelar" title="Cancelar" disabled={salvando} onClick={sair}>
                <X size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span className={pecas.soMobile}>Cancelar</span>
              </button>
              <button type="submit" className={`${pecas.botao} ${pecas.primario}`} aria-label="Salvar alterações" title="Salvar alterações" disabled={salvando}>
                {salvando ? <LoaderCircle className={pecas.girando} size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />}
                <span className={pecas.soMobile}>{salvando ? "Salvando…" : "Salvar"}</span>
              </button>
            </div>
          ) : (
            <button ref={botaoEditar} type="button" className={`${pecas.botao} ${pecas.primario}`} onClick={() => editar(perfil)}>
              <Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Editar perfil
            </button>
          )}
          {erro ? <p className={estilos.erroGeral} role="alert">{erro}</p> : null}
        </section>

        <section className={`${pecas.cartao} ${estilos.informacoes} plg-cartao`} aria-label="Informações pessoais">
          <div className={estilos.titulo}><h2>Informações pessoais</h2><p>{editando ? "Edite os dados e salve para aplicar" : "Usadas para identificar você na Plugga"}</p></div>
          <div className={estilos.campos}>
            {rascunho ? (
              <>
                <Entrada id={`${formulario}-name`} rotulo="Nome completo" icone={User} erro={problemas.name}>
                  {(props) => <input {...props} value={rascunho.name} maxLength={150} autoComplete="name" disabled={salvando} onChange={(e) => mudar({ name: e.target.value })} />}
                </Entrada>
                <Entrada id={`${formulario}-email`} rotulo="E-mail" icone={Mail}>
                  {(props) => <input {...props} type="email" value={perfil.email} disabled />}
                </Entrada>
                <Entrada id={`${formulario}-celular`} rotulo="Celular e WhatsApp" icone={Smartphone} erro={problemas.celular}>
                  {(props) => <input {...props} type="tel" autoComplete="tel-national" placeholder="(00) 00000-0000" value={rascunho.celular} disabled={salvando} onChange={(e) => mudar({ celular: mascaraTelefone(e.target.value) })} />}
                </Entrada>
                <Entrada id={`${formulario}-cargo`} rotulo="Função" icone={BriefcaseBusiness}>
                  {(props) => <input {...props} value={rascunho.cargo} maxLength={80} placeholder="Ex.: Comercial" autoComplete="organization-title" disabled={salvando} onChange={(e) => mudar({ cargo: e.target.value })} />}
                </Entrada>
              </>
            ) : (
              <>
                <Dado rotulo="Nome completo" icone={User} valor={perfil.name} />
                <Dado rotulo="E-mail" icone={Mail} valor={perfil.email} />
                <Dado rotulo="Celular e WhatsApp" icone={Smartphone} valor={perfil.celular ? formatarTelefone(perfil.celular) : null} vazio="Nenhum número cadastrado" aoAdicionar={() => editar(perfil, "celular")} />
                <Dado rotulo="Função" icone={BriefcaseBusiness} valor={perfil.cargo} vazio="Nenhuma função cadastrada" aoAdicionar={() => editar(perfil, "cargo")} />
              </>
            )}
          </div>
        </section>

        <section className={`${pecas.cartao} ${estilos.empresa} plg-cartao`} aria-label="Empresa">
          <div className={estilos.titulo}><h2>Empresa</h2></div>
          <div className={estilos.linhaEmpresa}>
            {icone(Building, 20)}
            <div><strong>Waze Energia</strong><small>Você participa como {papel.toLowerCase()}</small></div>
            <span className={estilos.chipPapel}>{papel}</span>
          </div>
        </section>
      </div>

      <div className={pecas.coluna}>
        <section className={`${estilos.completo} plg-cartao`} aria-label="Perfil completo">
          <div className={estilos.completoTopo}><h2>Perfil completo</h2><span>{feitos} de {itens.length}</span></div>
          <p className={estilos.total}><strong>{Math.round((feitos / itens.length) * 100)}%</strong><span>das informações preenchidas</span></p>
          <div className={estilos.barra} aria-hidden="true">
            <i style={{ flexGrow: feitos }} />
            {feitos < itens.length ? <i style={{ flexGrow: itens.length - feitos }} /> : null}
          </div>
          <ul className={estilos.itens}>
            {itens.map((item) => (
              <li key={item.rotulo} data-feito={item.feito || undefined}>
                {item.feito ? icone(CircleCheck, 16) : <i className={estilos.pendente} aria-hidden="true" />}
                <span>{item.rotulo}<span className={pecas.soLeitor}>{item.feito ? ": preenchido" : ": pendente"}</span></span>
                {!item.feito && item.campo ? <button type="button" aria-label={`Adicionar ${item.rotulo.toLowerCase()} ao perfil`} onClick={() => editar(perfil, item.campo)}>Adicionar</button> : null}
              </li>
            ))}
          </ul>
        </section>

        <SecaoDeConfiguracao icone={Globe} titulo="Fuso horário" descricao="Usado nas agendas, prazos e notificações">
          {rascunho ? (
            <CampoDeSelecao id={`${formulario}-fuso`} rotulo="Fuso horário" icone={Globe} className={estilos.selecaoDeFuso} opcoes={opcoesDeFuso(detectado)} desabilitado={salvando}
              valor={rascunho.fusoHorario ?? FUSO_AUTOMATICO} aoMudar={(valor) => mudar({ fusoHorario: valor === FUSO_AUTOMATICO ? null : valor as RascunhoDoPerfil["fusoHorario"] })} />
          ) : (
            <div className={estilos.fusoValor}>
              <div><strong>{rotuloDoFuso(perfil.fusoHorario ?? detectado)}</strong><small>{perfil.fusoHorario ? "Escolhido por você" : "Detectado pelo navegador"}</small></div>
              {icone(Clock, 16)}
            </div>
          )}
        </SecaoDeConfiguracao>
      </div>
    </form>
    </PainelDeEntrada>
  );
}

function Dado({ rotulo, icone: Icone, valor, vazio, aoAdicionar }: { rotulo: string; icone: LucideIcon; valor: string | null; vazio?: string; aoAdicionar?: () => void }) {
  return (
    <div className={estilos.dado}>
      <span className={pecas.rotulo}>{icone(Icone, 14)}{rotulo}</span>
      {valor
        ? <strong title={valor}>{valor}</strong>
        : <span className={estilos.vazio}><span>{vazio}</span><button type="button" aria-label={`Adicionar ${rotulo.toLowerCase()}`} onClick={aoAdicionar}>Adicionar</button></span>}
    </div>
  );
}

type PropsDaEntrada = { id: string; className: string; "aria-invalid"?: true; "aria-describedby"?: string };

function Entrada({ id, rotulo, icone: Icone, erro, children }: { id: string; rotulo: string; icone: LucideIcon; erro?: string; children: (props: PropsDaEntrada) => ReactNode }) {
  return (
    <div className={pecas.campo}>
      <label className={pecas.rotulo} htmlFor={id}>{icone(Icone, 14)}{rotulo}</label>
      {children({ id, className: pecas.entrada!, ...(erro ? { "aria-invalid": true, "aria-describedby": `${id}-erro` } : {}) })}
      {erro ? <span id={`${id}-erro`} className={pecas.erro} role="alert">{erro}</span> : null}
    </div>
  );
}

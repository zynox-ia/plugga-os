"use client";

import { ARQUIVO_DE_COMPRA_MAX_BYTES, tiposDeArquivoDeCompra, type PedidoDeCompra } from "@plugga/shared";
import { Banknote, Box, Building2, Check, ChevronDown, CircleAlert, MapPin, ReceiptText } from "lucide-react";
import { useState, type FormEvent } from "react";

import { decimalDigitado, hojeEmManaus, quantidadeLegivel, valorEmReais } from "../../../lib/compras";
import { entradaDoRecebimento, entradaInicial, itensComVinculo, numeroDigitado, type EstadoDaEntrada } from "../../../lib/estoque";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { AreaDeArquivo } from "../../financeiro/lancamentos/area-de-arquivo";
import { CampoDeData } from "../../ui/campo-de-data";
import { problemaDoArquivo } from "../nova-cotacao";
import { semErro } from "./acoes";
import { Cancelar, Recusa, subtituloDe, useEnvio, type JanelaDoPedido } from "./base-das-janelas";
import { dinheiro } from "./formato";
import estilos from "./janelas.module.css";
import { ICONE } from "./pecas";

/* ---------- 01L · Confirmar retirada ---------- */

const comInicialMaiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

const milesimos = (valor: string | number) => Math.round(Number(valor) * 1000);
const quantidadePt = (q: number) => (q / 1000).toLocaleString("pt-BR");

function itensPendentes(pedido: PedidoDeCompra) {
  const totais = new Map<string, number>();
  for (const entrega of pedido.recebimentos ?? []) {
    for (const l of entrega.linhas) {
      const reserva = milesimos(l.daReserva ?? 0);
      const chave = l.itemDoPedidoId;
      totais.set(chave, (totais.get(chave) ?? 0) + milesimos(l.quantidade) - reserva);
      totais.set(chave + "-reserva", (totais.get(chave + "-reserva") ?? 0) + reserva);
    }
  }
  return pedido.itens.flatMap((i) => {
    const parcela = (reserva: boolean, quantidade: string) => {
      const id = reserva ? i.id + "-reserva" : i.id;
      const recebido = totais.get(id) ?? 0;
      return { ...i, id, linha: i.id, reserva, quantidade, recebido, saldo: milesimos(quantidade) - recebido };
    };
    return [parcela(true, i.quantidadeReservada ?? "0"), parcela(false, i.quantidadeComprar ?? i.quantidade)];
  }).filter((i) => i.saldo > 0);
}

function avisoDaFalta(faltas: { descricao: string; falta: number; unidade: string | null }[]) {
  if (faltas.length > 1) return `Faltam materiais de ${faltas.length} itens. O pedido continua em Retirada até chegarem.`;
  const item = faltas[0];
  if (!item) return null;
  const unidade = item.unidade ?? "un";
  const nome = item.descricao.toLocaleLowerCase("pt-BR");
  const plural = item.falta > 1000 && /^[a-zá-ú]+[aoe]$/i.test(nome);
  const material = unidade === "un" && (plural || item.falta === 1000)
    ? `${quantidadePt(item.falta)} ${nome}${plural ? "s" : ""}`
    : `${quantidadePt(item.falta)} ${unidade} de ${nome}`;
  return item.falta > 1000 ? `Faltam ${material}. O pedido continua em Retirada até chegarem.`
    : `Falta ${material}. O pedido continua em Retirada até chegar.`;
}

export function JanelaRetirada(p: JanelaDoPedido) {
  const { pedido } = p;
  const envio = useEnvio(p);
  const doEstoque = pedido.origemAtendimento === "estoque";
  const reposicao = pedido.destino.tipo === "estoque";
  const escolhida = pedido.cotacoes.find((c) => c.id === pedido.cotacaoSelecionadaId);
  const itens = itensPendentes(pedido);
  const notas = pedido.notas ?? [];
  const [operacaoId] = useState(() => crypto.randomUUID());
  const [recebidoEm, setRecebidoEm] = useState(() => hojeEmManaus());
  const [notaId, setNotaId] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [valor, setValor] = useState(() => notas.length ? "" : valorEmReais(pedido.valorCotado) ?? "");
  const [confirmarDiferenca, setConfirmarDiferenca] = useState(false);
  const [quantidades, setQuantidades] = useState<Record<string, string>>(() => Object.fromEntries(itens.map((i) => [i.id, quantidadePt(i.saldo)])));
  const [digitadas, setDigitadas] = useState<Record<string, string>>({});
  const [aproveitar, setAproveitar] = useState<Record<string, boolean>>({});
  const [entrada, setEntrada] = useState<EstadoDaEntrada>(() => doEstoque ? {} : entradaInicial(pedido));
  const [erros, setErros] = useState<Record<string, string>>({});
  const vinculados = doEstoque ? [] : itensComVinculo(pedido);
  const destino = reposicao ? "o estoque" : pedido.destino.obra?.nome ?? pedido.destino.cliente?.nome ?? "uso interno";
  const mudarEntrada = (id: string, parcial: Partial<EstadoDaEntrada[string]>) => setEntrada((e) => ({ ...e, [id]: { ...e[id]!, ...parcial } }));
  const diferenca = envio.porCampo.confirmarDiferenca;
  function reverDiferenca() {
    setConfirmarDiferenca(false);
    if (diferenca) { envio.setPorCampo({}); envio.setErro(null); }
  }
  const manual = new Map(Object.entries(pedido.entradasDisponiveis ?? {}).map(([id, valor]) => [id, milesimos(valor)]));
  const entradas: EstadoDaEntrada = {};
  const parcelas = itens.map((i) => {
    const texto = quantidades[i.id] ?? "";
    const numero = numeroDigitado(texto);
    const chegou = milesimos(numero ?? 0);
    const estoque = i.reserva ? null : i.itemDeEstoque?.id;
    const disponivel = estoque ? manual.get(estoque) ?? 0 : 0;
    const usar = aproveitar[i.id] ? Math.min(chegou, disponivel) : 0;
    if (estoque) manual.set(estoque, disponivel - usar);
    const nova = chegou - usar;
    const e = entrada[i.id];
    if (nova && e) {
      const digitada = digitadas[i.id];
      const qtd = numeroDigitado(digitada ?? quantidadePt(nova));
      entradas[i.id] = { ...e, quantidade: qtd === null ? "" : String(qtd).replace(".", ",") };
    }
    return { ...i, texto, chegou, disponivel, usar, nova, falta: i.saldo - chegou, invalida: numero === null || chegou > i.saldo };
  });
  const comFornecedor = !doEstoque && parcelas.some((i) => !i.reserva && i.chegou > 0);
  const novaNota = comFornecedor && !notaId;
  const aviso = avisoDaFalta(parcelas.filter((i) => i.falta > 0));

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    const novos: Record<string, string> = {};
    const hoje = hojeEmManaus();
    if (!recebidoEm) novos.recebidoEm = "Informe o dia do recebimento.";
    else if (recebidoEm > hoje) novos.recebidoEm = "O recebimento não pode ser numa data futura.";
    else if (recebidoEm < hojeEmManaus(new Date(pedido.createdAt))) novos.recebidoEm = "Não pode ser antes da abertura do pedido.";
    const linhas = pedido.itens.flatMap(({ id }) => {
      const compra = parcelas.find((i) => i.id === id);
      const reserva = parcelas.find((i) => i.linha === id && i.reserva)?.chegou ?? 0;
      const total = (compra?.chegou ?? 0) + reserva;
      return total > 0 ? [{
        itemDoPedidoId: id, quantidade: String(total / 1000),
        ...(reserva && { daReserva: String(reserva / 1000) }),
        ...(compra?.usar && { aproveitada: String(compra.usar / 1000) }),
      }] : [];
    });
    if (!linhas.length) novos.itens = "Selecione o que chegou.";
    for (const i of parcelas) {
      if (i.invalida) novos[i.id] = `Informe uma quantidade de 0 a ${quantidadePt(i.saldo)}.`;
      const e = entradas[i.id];
      if (e?.marcado && milesimos(numeroDigitado(e.quantidade) ?? 0) > i.nova) novos[`${i.id}-quantidade`] = "Use apenas o que chegou e ainda não entrou.";
    }
    const v = decimalDigitado(valor);
    if (novaNota && (!v || Number(v) <= 0)) novos.valor = "Informe o valor da nota, como 1.450,00.";
    if (novaNota && arquivo) {
      if (arquivo.size > ARQUIVO_DE_COMPRA_MAX_BYTES) novos.arquivo = "O arquivo passa de 25 MB.";
      else if (!/\.xml$/i.test(arquivo.name) && problemaDoArquivo(arquivo)) novos.arquivo = "Envie PDF, XML, JPG ou PNG.";
    }
    const noEstoque = entradaDoRecebimento(entradas);
    Object.assign(novos, noEstoque.erros);
    setErros(novos);
    if (Object.keys(novos).length) return;
    void envio.agir({
      acao: "confirmar_recebimento", operacaoId, versao: pedido.recebimentos?.length ?? 0, recebidoEm, linhas,
      ...(novaNota ? { valorFaturado: v! } : comFornecedor && notaId ? { notaId } : {}),
      ...(diferenca && confirmarDiferenca && { confirmarDiferenca }),
      ...(noEstoque.entrada ? { entradaNoEstoque: noEstoque.entrada } : {}),
    }, novaNota ? arquivo ?? undefined : undefined);
  }

  return <ModalPadrao titulo="Confirmar retirada" subtitulo={subtituloDe(pedido)} icone={MapPin} aoFechar={p.aoFechar} onSubmit={salvar}
    rodape={<><Cancelar /><button type="submit" className={m.primario} disabled={envio.enviando}><Check size={16} {...ICONE} />Confirmar retirada</button></>}>
    <Recusa texto={envio.erro} />
    <div className={`${estilos.destaque} ${estilos.destaqueComIcone} ${estilos.retirada}`}>
      <i aria-hidden="true">{doEstoque ? <Box size={18} {...ICONE} /> : <Building2 size={18} {...ICONE} />}</i>
      <div><strong>{doEstoque ? "Do estoque" : escolhida?.fornecedor.nome ?? "Fornecedor"}</strong><span>Para {destino}</span></div>
      {!doEstoque && pedido.valorCotado ? <span className={estilos.valor}>{dinheiro(pedido.valorCotado)}</span> : null}
    </div>
    <div className={estilos.secao}>
      <p className={estilos.secaoTitulo}>O que chegou</p>
      <ul className={estilos.chegou}>
        {parcelas.map((i) => {
          const vinculado = vinculados.some((v) => v.id === i.id);
          const e = entradas[i.id];
          const unidade = i.unidade ?? "un";
          const seletor = unidade === "un" && i.saldo % 1000 === 0 && i.saldo <= 100000;
          const fonte = pedido.escopoCompra ? i.reserva ? "Estoque" : "Fornecedor" : null;
          const rotulo = `Quantidade recebida de ${i.descricao}${fonte ? " · " + fonte : ""}`;
          function mudar(texto: string) {
            setQuantidades({ ...quantidades, [i.id]: texto });
            setDigitadas(semErro(digitadas, i.id));
            reverDiferenca();
            setErros({});
          }
          return <li key={i.id}>
            <div className={estilos.chegouTopo}>
              <label>
                <input className={estilos.caixaSelecao} type="checkbox" disabled={envio.enviando} checked={i.chegou > 0} onChange={(ev) => mudar(ev.target.checked ? quantidadePt(i.saldo) : "0")} />
                <span title={i.descricao}>{fonte && <strong>{fonte} · </strong>}{i.descricao}</span>
              </label>
              <div className={estilos.quantidadeDoItem} data-falta={i.falta !== 0}>
                {seletor ? <>
                  <select aria-label={rotulo} value={i.texto} onChange={(ev) => mudar(ev.target.value)}>
                    {Array.from({ length: i.saldo / 1000 + 1 }, (_, n) => <option key={n} value={n}>{n} de {i.saldo / 1000}</option>)}
                  </select>
                  <ChevronDown size={14} {...ICONE} />
                </> : <>
                  <input aria-label={rotulo} inputMode="decimal" autoComplete="off" value={i.texto}
                    onBlur={() => { if (!i.invalida) setQuantidades((atuais) => ({ ...atuais, [i.id]: quantidadePt(i.chegou) })); }} onChange={(ev) => mudar(ev.target.value)} />
                  <span>de {quantidadeLegivel(String(i.saldo / 1000), unidade)}</span>
                </>}
              </div>
            </div>
            {i.recebido > 0 && <small>Já recebido {quantidadePt(i.recebido)} de {quantidadeLegivel(i.quantidade, unidade)}</small>}
            {erros[i.id] && <span className={m.erro} role="alert">{erros[i.id]}</span>}
            {vinculado && i.disponivel > 0 && i.chegou > 0 && <label className={estilos.entradaOpcao}>
              <input className={estilos.caixaSelecao} type="checkbox" disabled={envio.enviando} checked={!!i.usar} onChange={(ev) => { setAproveitar({ ...aproveitar, [i.id]: ev.target.checked }); setDigitadas(semErro(digitadas, i.id)); }} />
              Aproveitar {quantidadePt(Math.min(i.disponivel, i.chegou))} {unidade} da entrada manual
            </label>}
            {vinculado && e && !reposicao && <label className={estilos.entradaOpcao}>
              <input className={estilos.caixaSelecao} type="checkbox" disabled={envio.enviando} checked={e.marcado} aria-label={`Dar entrada no estoque de ${i.descricao}`} onChange={(ev) => mudarEntrada(i.id, { marcado: ev.target.checked })} />
              Dar entrada no estoque
            </label>}
            {vinculado && e?.marcado ? <div className={estilos.camposDaEntrada}>
              <label className={estilos.campoCurto}><span>Entrou no estoque</span>
                <div data-erro={erros[`${i.id}-quantidade`] ? "true" : undefined}><input inputMode="decimal" readOnly={reposicao} autoComplete="off" value={digitadas[i.id] ?? e.quantidade} onChange={(ev) => setDigitadas({ ...digitadas, [i.id]: ev.target.value })} aria-invalid={erros[`${i.id}-quantidade`] ? true : undefined} /><em>{unidade}</em></div>
                {erros[`${i.id}-quantidade`] ? <span className={m.erro} role="alert">{comInicialMaiuscula(erros[`${i.id}-quantidade`]!)}</span> : null}
              </label>
              <label className={estilos.campoCurto}><span>Custo unitário</span>
                <div data-erro={erros[`${i.id}-custo`] ? "true" : undefined}><em>R$</em><input inputMode="decimal" autoComplete="off" placeholder="0,00" value={e.custo} onChange={(ev) => mudarEntrada(i.id, { custo: ev.target.value })} aria-invalid={erros[`${i.id}-custo`] ? true : undefined} /></div>
                {erros[`${i.id}-custo`] ? <span className={m.erro} role="alert">{comInicialMaiuscula(erros[`${i.id}-custo`]!)}</span> : null}
              </label>
            </div> : null}
          </li>;
        })}
      </ul>
    </div>
    {erros.itens && <span className={m.erro} role="alert">{erros.itens}</span>}
    {aviso && <p className={estilos.pendencia} role="status"><CircleAlert size={16} {...ICONE} />{aviso}</p>}
    {comFornecedor && notas.length > 0 && <CampoDeSelecao id="nota-retirada" rotulo="Nota fiscal" icone={ReceiptText}
      valor={notaId || "nova"} desabilitado={envio.enviando}
      aoMudar={(id) => { setNotaId(id === "nova" ? "" : id); reverDiferenca(); setErros({}); }}
      opcoes={[{ value: "nova", label: "Nova nota" }, ...notas.map((n, i) => ({
        value: n.id, label: [`Usar nota ${i + 1}`, dinheiro(n.valor), n.arquivo?.nome].filter(Boolean).join(" · "),
      }))]} />}
    <div className={novaNota ? estilos.duas : undefined}>
      <div className={m.campo}>
        <label htmlFor="retirado-em">Retirado em</label>
        <CampoDeData id="retirado-em" rotulo="Retirado em" valor={recebidoEm} aoMudar={(dia) => { setRecebidoEm(dia); setErros((atuais) => semErro(atuais, "recebidoEm")); }} min={hojeEmManaus(new Date(pedido.createdAt))} max={hojeEmManaus()} entregaForaDoLimite invalido={Boolean(erros.recebidoEm)} mostrarErro={false} />
        {erros.recebidoEm ? <span className={m.erro} role="alert">{erros.recebidoEm}</span> : null}
      </div>
      {novaNota ? <CampoDeTexto id="retirada-valor" rotulo="Valor da nota" icone={Banknote} inputMode="decimal" autoComplete="off" placeholder="R$ 0,00" value={valor} erro={erros.valor} onChange={(e) => { setValor(e.target.value); reverDiferenca(); }} onBlur={() => { const d = decimalDigitado(valor); if (d) setValor(valorEmReais(d) ?? valor); }} /> : null}
    </div>
    {novaNota && <AreaDeArquivo arquivo={arquivo} aoEscolher={setArquivo} titulo="Arraste a nota fiscal ou clique para escolher" tituloNoCelular="Escolha a nota fiscal"
      apoio="PDF, XML, JPG ou PNG até 25 MB" aceita={[...tiposDeArquivoDeCompra, ".xml"].join(",")} rotulo="Arquivo da nota fiscal" erro={erros.arquivo} desabilitado={envio.enviando} />}
    {diferenca && <label className={estilos.entradaOpcao}>
      <input type="checkbox" checked={confirmarDiferenca} required onChange={(ev) => setConfirmarDiferenca(ev.target.checked)} />
      Confirmo a diferença entre as notas e o valor pago.
    </label>}
  </ModalPadrao>;
}

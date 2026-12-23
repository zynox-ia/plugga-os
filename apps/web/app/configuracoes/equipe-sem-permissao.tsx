"use client";

import { ArrowLeft, Lock } from "lucide-react";

import { traco } from "./equipe-partes";
import estilos from "./equipe.module.css";
import { IconeDoBotao } from "./pecas";
import pecas from "./pecas.module.css";

/** Quem abre o endereço da Equipe sem gerir ninguém (Figma 262:337703). */
export function EquipeSemPermissao({ aoVoltar }: { aoVoltar: () => void }) {
  return (
    <section className={`${pecas.cartao} ${estilos.semPermissao} plg-cartao`} aria-labelledby="sem-equipe">
      <span aria-hidden="true"><Lock {...traco} size={26} /></span>
      <h2 id="sem-equipe">Você não tem acesso a Equipe</h2>
      <p>Só administradores e gestores veem e mudam quem acessa a Plugga. Se precisar convidar alguém ou mudar um acesso, fale com quem administra o sistema.</p>
      <button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={aoVoltar}><IconeDoBotao icone={ArrowLeft} />Voltar para Perfil</button>
    </section>
  );
}

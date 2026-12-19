"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LogOut, Settings, SlidersHorizontal, User } from "lucide-react";

import { papelDoAcesso } from "@plugga/shared";

import { ROTULO_DO_PAPEL } from "../lib/organizacao";
import { useSessionUser } from "../lib/use-session-user";
import styles from "./shell-figma.module.css";

/**
 * Menu da conta, aberto pela engrenagem da barra superior. Reúne perfil,
 * preferências e o Sair — sair é uma ação entre
 * outras da conta, não a única, e como botão solto tinha peso demais.
 */
export function UserMenu() {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const { usuario } = useSessionUser();
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;

    const aoClicarFora = (evento: MouseEvent) => {
      if (!container.current?.contains(evento.target as Node)) fecharMenu();
    };
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") fecharMenu();
    };

    document.addEventListener("mousedown", aoClicarFora);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("mousedown", aoClicarFora);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [aberto]);

  async function sair() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Best-effort: a sessão pode já ter sido revogada no servidor.
    } finally {
      router.push("/login");
    }
  }

  function fecharMenu() {
    setAberto(false);
  }

  function alternarMenu() {
    if (aberto) fecharMenu();
    else setAberto(true);
  }

  function irPara(rota: string) {
    fecharMenu();
    router.push(rota);
  }

  return (
    <div className={`${styles.popoverWrap} user-menu`} ref={container}>
      <button
        className={styles.topbarIconBtn}
        type="button"
        onClick={alternarMenu}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-label="Abrir menu da conta"
        title="Conta e configurações"
      >
        <Settings size={18} strokeWidth={1.7} aria-hidden="true" />
      </button>

      {aberto ? (
        <div className={`${styles.popoverPanel} ${styles.userPanel}`} role="menu">
          {usuario ? (
            <div className={styles.userHeader}>
              <div className={styles.userNameRow}>
                <strong className={styles.userName}>{usuario.name}</strong>
                <span className={styles.userRoleTag}>
                  {ROTULO_DO_PAPEL[papelDoAcesso(usuario.acesso)]}
                </span>
              </div>
              <span className={styles.userEmail}>{usuario.email}</span>
            </div>
          ) : null}

          <div className={styles.userOptions}>
            <button
              className={styles.userItem}
              type="button"
              role="menuitem"
              onClick={() => irPara("/configuracoes?aba=perfil")}
            >
              <User size={18} strokeWidth={1.7} aria-hidden="true" />
              <span>Meu perfil</span>
            </button>
            <button
              className={styles.userItem}
              type="button"
              role="menuitem"
              onClick={() => irPara("/configuracoes")}
            >
              <SlidersHorizontal size={18} strokeWidth={1.7} aria-hidden="true" />
              <span>Configurações</span>
            </button>

            <div className={styles.userDivider} role="separator" />

            <button
              className={`${styles.userItem} ${styles.userItemDanger}`}
              type="button"
              role="menuitem"
              onClick={sair}
            >
              <LogOut size={18} strokeWidth={1.7} aria-hidden="true" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

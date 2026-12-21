"use client";

import { useEffect, useState } from "react";
import { User } from "lucide-react";

import { fotoDoPerfil } from "../lib/perfil";
import { useSessionUser } from "../lib/use-session-user";
import styles from "./shell-figma.module.css";

/**
 * Cartão de quem está logado, no pé da barra lateral. Ocupa o lugar do antigo
 * aviso "Fundação local", que informava um estado de projeto e não algo que
 * ajudasse quem está usando o sistema.
 */
export function SidebarUser() {
  const { usuario } = useSessionUser();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const exibeUsuario = mounted ? usuario : null;

  return (
    <div className={`${styles.sidebarUserCard} sidebar-user`} suppressHydrationWarning>
      <span
        className={`${styles.sidebarUserAvatar} sidebar-user-avatar`}
        aria-hidden="true"
        suppressHydrationWarning
      >
        {exibeUsuario?.fotoEm ? <img src={fotoDoPerfil(exibeUsuario.fotoEm)} alt="" /> : <User size={18} strokeWidth={1.8} />}
      </span>
      <span className={`${styles.sidebarUserInfo} sidebar-user-info`} suppressHydrationWarning>
        <strong className={styles.sidebarUserName} suppressHydrationWarning>
          {exibeUsuario?.name ?? "Carregando…"}
        </strong>
        <span className={styles.sidebarUserEmail} suppressHydrationWarning>
          {exibeUsuario?.email ?? ""}
        </span>
      </span>
    </div>
  );
}

"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";

import { NotificationsMenu } from "./notifications-menu";
import { PluggaShell } from "./plugga-shell";
import { SidebarUser } from "./sidebar-user";
import { UserMenu } from "./user-menu";
import { navGroupsForAccess, paginaDaRota } from "../lib/navigation";
import { SessionUserProvider, useSessionUser } from "../lib/use-session-user";

/**
 * Rotas que renderizam sozinhas, sem barra lateral, topo nem `SessionUserProvider`.
 *
 * As de auth estão aqui porque a sessão ainda não existe. As páginas legais
 * ficam fora do shell porque são abertas sem conta. `/auth/google/complete`
 * está porque some em milissegundos:
 * montar a aplicação inteira para depois trocar de página é um flash de chrome
 * que a pessoa vê e não entende. `/design-system` tem layout próprio dedicado.
 */
const PUBLIC_AUTH_PATHS = [
  "/login",
  "/auth/mfa",
  "/auth/accept-invite",
  "/auth/reset",
  "/auth/google/complete",
  "/privacidade",
  "/termos",
];

function ShellContent({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const { usuario } = useSessionUser();
  // A troca de tela roda numa transição: o React mantém a tela atual até a
  // nova estar pronta (sem "Carregando…" de página inteira, que o React segura
  // por no mínimo ~300 ms mesmo quando o servidor responde em 20 ms) e expõe o
  // "em andamento" para a barra de progresso do shell.
  const [navegando, iniciarNavegacao] = useTransition();
  const acesso = usuario?.acesso ?? null;
  const { navId, pageTitle, pageChild } = paginaDaRota(pathname);

  return (
    <PluggaShell
      navigation={usuario ? navGroupsForAccess(acesso) : []}
      activeId={navId}
      pageTitle={pageTitle}
      {...(pageChild ? { pageChild } : {})}
      topbarActions={
        <>
          <NotificationsMenu />
          <UserMenu />
        </>
      }
      sidebarFooter={
        <div className="sidebar-bottom">
          <SidebarUser />
        </div>
      }
      navegando={navegando}
      onNavigate={(id) => {
        if (id.startsWith("/")) iniciarNavegacao(() => router.push(id));
      }}
    >
      {children}
    </PluggaShell>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (PUBLIC_AUTH_PATHS.includes(pathname) || pathname.startsWith("/design-system")) {
    return <>{children}</>;
  }

  return (
    <SessionUserProvider>
      <ShellContent>{children}</ShellContent>
    </SessionUserProvider>
  );
}

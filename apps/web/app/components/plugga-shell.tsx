"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  HardHat,
  Home,
  LayoutGrid,
  Menu,
  Package,
  Search,
  Settings,
  Sparkles,
  Users,
  Wrench,
  X,
  Zap,
} from "lucide-react";

import { AssistenteIA } from "./assistente-ia";
import { GlobalSearchModal } from "./global-search-modal";
import styles from "./shell-figma.module.css";
import { SecaoNaTrilha } from "./trilha-de-configuracoes";

/** Rola só a lista (não o shell) até `elemento` ficar inteiro nela, com uma folga. */
function mostrarNaLista(lista: HTMLElement, elemento: Element) {
  const area = lista.getBoundingClientRect();
  const caixa = elemento.getBoundingClientRect();
  const folga = 8;
  if (caixa.bottom > area.bottom - folga) lista.scrollTop += caixa.bottom - area.bottom + folga;
  if (caixa.top < area.top + folga) lista.scrollTop -= area.top + folga - caixa.top;
}

export type IconName =
  | "home"
  | "pulse"
  | "users"
  | "briefcase"
  | "settings"
  | "bolt"
  | "wrench"
  | "wallet"
  | "chart"
  | "hardhat"
  | "package"
  | "sparkles";

export type ShellNavItem = {
  id: string;
  label: string;
  icon?: IconName;
  /** Desenhado, sem tela ainda: aparece apagado e não navega. */
  disabled?: boolean;
};

export type ShellNavGroup = {
  id: string;
  label: string;
  items: ShellNavItem[];
  /** Departamento: vira linha clicável que abre/fecha os processos abaixo. */
  collapsible?: boolean;
  /** Clicar no departamento abre a primeira tela dele (o CRM abre Pipelines), além de mostrar os processos. */
  abrePrimeiraTela?: boolean;
  icon?: IconName;
  /** Cabeçalho da seção desenhado acima do grupo. */
  section?: string;
};

function NavIcon({ name }: { name: IconName }) {
  const props = { size: 18, strokeWidth: 1.7, "aria-hidden": true as const };
  switch (name) {
    case "home":
      return <LayoutGrid {...props} />;
    case "pulse":
      return <Activity {...props} />;
    case "users":
      return <Users {...props} />;
    case "briefcase":
      return <Briefcase {...props} />;
    case "settings":
      return <Settings {...props} />;
    case "bolt":
      return <Zap {...props} />;
    case "wrench":
      return <Wrench {...props} />;
    case "wallet":
      return <CreditCard {...props} />;
    case "chart":
      return <BarChart3 {...props} />;
    case "hardhat":
      return <HardHat {...props} />;
    case "package":
      return <Package {...props} />;
    case "sparkles":
      return <Sparkles {...props} />;
  }
}

export function ShellCard({
  children,
  className = "",
  tone,
  style,
}: {
  children: ReactNode;
  className?: string;
  tone?: "accent" | "warm";
  style?: import("react").CSSProperties;
}) {
  return (
    <article className={`shell-card${tone ? ` shell-card--${tone}` : ""} ${className}`} style={style}>
      {children}
    </article>
  );
}

export function StatusPill({
  children,
  variant = "neutral",
}: {
  children: ReactNode;
  variant?: "neutral" | "success" | "warning" | "danger";
}) {
  return <span className={`status-pill status-pill--${variant}`}>{children}</span>;
}

export function ShellTable({ children, caption }: { children: ReactNode; caption: string }) {
  return (
    <div className="table-wrap">
      <table>
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export function PluggaShell({
  children,
  navigation,
  onNavigate,
  activeId,
  topbarActions,
  sidebarFooter,
  pageTitle,
  pageChild,
  navegando = false,
}: {
  children: ReactNode;
  navigation: ShellNavGroup[];
  onNavigate?: (id: string) => void;
  /** Controlled sync (e.g. from usePathname()) — keeps the header/active nav item correct on hard navigation. */
  activeId: string;
  /** Optional extra controls rendered in the topbar, before the avatar (e.g. logout). */
  topbarActions?: ReactNode;
  /** Fixo no pé da barra lateral (Meta + Usuário). */
  sidebarFooter?: ReactNode;
  /** Título da rota atual. */
  pageTitle: string;
  /** Um terceiro nível da trilha do topo, para a página que mora dentro de outra (Tarefas dentro da Visão geral). */
  pageChild?: string;
  /**
   * Troca de tela em andamento. Desenha uma barra fina no topo, que só aparece
   * se a troca passar de ~150 ms: a tela rápida não pisca, a lenta não parece
   * travada.
   */
  navegando?: boolean;
}) {
  const [activeView, setActiveView] = useState(activeId);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const lista = useRef<HTMLElement>(null);
  const grupoAberto = useRef<string | null>(null);

  useEffect(() => {
    setActiveView(activeId);
    grupoAberto.current = null;
  }, [activeId]);

  const selectView = (view: string) => {
    setActiveView(view);
    setMobileNavOpen(false);
    onNavigate?.(view);
  };

  const isCollapsed = mounted && sidebarCollapsed;
  const navGroups = navigation;

  const activeDepartmentLabel = useMemo(() => {
    const found = navGroups.find(
      // Os departamentos e, como no Figma, o grupo "Visão geral" do Dashboard.
      (group) => (group.collapsible || group.label === "Visão geral") && group.items.some((item) => item.id === activeView),
    );
    return found?.label ?? "Plugga";
  }, [navGroups, activeView]);

  const isOpen = (group: ShellNavGroup) => {
    if (!group.collapsible) return true;
    if (isCollapsed) return false;
    if (group.id in openGroups) {
      return !!openGroups[group.id];
    }
    return group.items.some((item) => item.id === activeView);
  };

  const toggleGroup = (id: string) => {
    const group = navGroups.find((g) => g.id === id);
    if (!group) return;
    if (isCollapsed) {
      const primeiraOpcao = group.items[0];
      if (primeiraOpcao && !primeiraOpcao.disabled) selectView(primeiraOpcao.id);
      return;
    }
    const primeiraTela = group.abrePrimeiraTela ? group.items.find((item) => !item.disabled)?.id : undefined;
    const irParaPrimeira = primeiraTela !== undefined && primeiraTela !== activeView;
    // Indo para a primeira tela, o grupo fica aberto; o menu do celular também, para escolher outro processo.
    const atualmenteAberto = !irParaPrimeira && isOpen(group);
    grupoAberto.current = atualmenteAberto ? null : id;
    setOpenGroups((prev) => {
      if (atualmenteAberto) return { ...prev, [id]: false };
      const fechados: Record<string, boolean> = {};
      for (const outro of navGroups) fechados[outro.id] = false;
      return { ...fechados, [id]: true };
    });
    if (irParaPrimeira) {
      setActiveView(primeiraTela);
      onNavigate?.(primeiraTela);
    }
  };

  useEffect(() => {
    const quadro = requestAnimationFrame(() => {
      const nav = lista.current;
      if (!nav) return;
      const alvo =
        grupoAberto.current ??
        navigation.find((grupo) => grupo.items.some((item) => item.id === activeView))?.id;
      const filhos =
        (alvo ? nav.querySelector(`.nav-children[data-grupo="${alvo}"]`) : null) ??
        nav.querySelector(".nav-children");
      if (!filhos) return;
      const ultimo = filhos.lastElementChild;
      if (ultimo) mostrarNaLista(nav, ultimo);
      const cabecalho = filhos.previousElementSibling;
      if (cabecalho) mostrarNaLista(nav, cabecalho);
    });
    return () => cancelAnimationFrame(quadro);
  }, [activeView, openGroups, isCollapsed, navigation]);

  const mainNavGroups = navGroups.filter((g) => g.id !== "ferramentas");
  const toolsNavGroups = navGroups.filter((g) => g.id === "ferramentas");

  const renderNavGroup = (group: ShellNavGroup) => {
    const aberto = isOpen(group);
    const contemAtivo = group.items.some((item) => item.id === activeView);

    const itens = group.items.map((item) => {
      const ativo = activeView === item.id;
      return (
        <button
          className={`${styles.navItem} nav-item${ativo ? ` ${styles.navItemActive} nav-item--active` : ""}${item.disabled ? ` ${styles.navItemPending} nav-item--pending` : ""}`}
          key={item.id}
          type="button"
          onClick={() => !item.disabled && selectView(item.id)}
          disabled={item.disabled}
          aria-current={ativo ? "page" : undefined}
          title={isCollapsed ? item.label : undefined}
        >
          {isCollapsed || item.icon ? (
            <span className={styles.navIcon}>
              <NavIcon name={item.icon ?? (group.collapsible ? "pulse" : "settings")} />
            </span>
          ) : null}
          <span className={`${styles.navItemLabel} nav-item-label`}>{item.label}</span>
        </button>
      );
    });

    return (
      <div
        className={`${styles.navGroup} nav-group${group.id === "ferramentas" ? " nav-group--ferramentas" : ""}`}
        key={group.id}
      >
        {group.section ? (
          <span className={`${styles.navSection} nav-section`}>{group.section}</span>
        ) : null}

        {group.collapsible ? (
          <>
            <button
              className={`${styles.navParent} nav-parent${contemAtivo ? ` ${styles.navParentCurrent} nav-parent--current` : ""}`}
              type="button"
              onClick={() => toggleGroup(group.id)}
              aria-label={group.label}
              title={isCollapsed ? group.label : undefined}
              aria-expanded={isCollapsed ? undefined : aberto}
              aria-controls={isCollapsed ? undefined : `nav-group-${group.id}`}
            >
              <span className={styles.navIcon}>
                <NavIcon name={group.icon ?? "briefcase"} />
              </span>
              <span className={`${styles.navItemLabel} nav-item-label`} title={group.label}>
                {group.label}
              </span>
              <span
                className={`${styles.navChevron}${aberto ? ` ${styles.navChevronOpen}` : ""} nav-chevron${aberto ? " nav-chevron--open" : ""}`}
                aria-hidden="true"
              >
                <ChevronRight size={14} strokeWidth={1.8} />
              </span>
            </button>
            {aberto ? (
              <div
                className={`${styles.navChildren} nav-children`}
                id={`nav-group-${group.id}`}
                data-grupo={group.id}
              >
                {itens}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <span className={`${styles.navLabel} nav-label`}>{group.label}</span>
            {itens}
          </>
        )}
      </div>
    );
  };

  return (
    <div
      className={`${styles.shell} app-shell${isCollapsed ? " app-shell--collapsed" : ""}`}
      suppressHydrationWarning
    >
      <a className="skip-link" href="#main-content">
        Pular para o conteúdo
      </a>

      <div
        className={`${styles.mobileBackdrop}${mobileNavOpen ? ` ${styles.mobileBackdropOpen}` : ""}`}
        aria-hidden="true"
        onClick={() => setMobileNavOpen(false)}
      />

      <div className={styles.shellBody}>
        <aside
          className={`${styles.sidebar} sidebar${mobileNavOpen ? ` ${styles.sidebarOpen} sidebar--open` : ""}${isCollapsed ? ` ${styles.sidebarCollapsed} sidebar--collapsed` : ""}`}
          aria-label="Navegação principal"
          id="main-navigation"
          suppressHydrationWarning
        >
        <div className={`${styles.brandLockup} brand-lockup`}>
          <span
            className={`${styles.brandMark} brand-mark`}
            onClick={() => isCollapsed && setSidebarCollapsed(false)}
            style={{ cursor: isCollapsed ? "pointer" : "default" }}
            title={isCollapsed ? "Clique para expandir a barra lateral" : undefined}
          >
            <img
              src={isCollapsed ? "/brand/icone-branco.svg" : "/brand/logo-branco.svg"}
              alt="Plugga"
              className={isCollapsed ? styles.brandLogoSymbol : styles.brandLogoFull}
            />
          </span>

          <button
            className={`${styles.collapseBtn} brand-badge brand-badge--interactive`}
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            title={isCollapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
          >
            <span>OS</span>
            {isCollapsed ? (
              <ChevronRight size={12} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <ChevronLeft size={12} strokeWidth={2.2} aria-hidden="true" />
            )}
          </button>

          <button
            className={styles.mobileCloseBtn}
            type="button"
            aria-label="Fechar navegação"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={20} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <nav ref={lista} className={`${styles.sidebarNav} sidebar-nav`}>
          <div className={`${styles.navShape} sidebar-nav-shape sidebar-nav-shape--main`}>
            {mainNavGroups.map(renderNavGroup)}
          </div>
          {toolsNavGroups.length > 0 ? (
            <div className={`${styles.navShape} sidebar-nav-shape sidebar-nav-shape--tools`}>
              {toolsNavGroups.map(renderNavGroup)}
            </div>
          ) : null}
        </nav>

        <div className={styles.sidebarBottom}>{sidebarFooter}</div>
      </aside>

      <div className={`${styles.shellMain} shell-main`}>
        {navegando ? (
          <div className="navegacao-progresso" role="progressbar" aria-label="Abrindo a tela" />
        ) : null}

        <header className={`${styles.topbar} topbar`}>
          <button
            className={`${styles.menuToggle} menu-toggle`}
            type="button"
            aria-expanded={mobileNavOpen}
            aria-controls="main-navigation"
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <span className="sr-only">Abrir navegação</span>
            <Menu size={20} strokeWidth={1.8} aria-hidden="true" />
          </button>

          <img src="/brand/logo-verde.svg" alt="Plugga" className={styles.mobileTopbarLogo} />

          <div className={`${styles.topbarContext} topbar-context`}>
            <Home className={styles.contextHomeIcon} size={18} strokeWidth={1.7} aria-hidden="true" />
            <span className={`${styles.contextKicker} context-kicker`}>{pageTitle === "Configurações" ? pageTitle : activeDepartmentLabel}</span>
            <span className={`${styles.contextDivider} context-divider`} aria-hidden="true">
              /
            </span>
            {pageChild ? <>
              <span className={`${styles.contextPage} ${styles.contextPaiDaPagina} context-page`}>{pageTitle}</span>
              <span className={`${styles.contextDivider} context-divider`} aria-hidden="true">/</span>
              <span className={`${styles.contextPage} context-page`}>{pageChild}</span>
            </> : <span className={`${styles.contextPage} context-page`}>{pageTitle === "Configurações" ? <SecaoNaTrilha /> : pageTitle}</span>}
          </div>

          <button
            type="button"
            className={styles.searchTrigger}
            onClick={() => setSearchOpen(true)}
            aria-label="Buscar no sistema"
          >
            <Search size={18} strokeWidth={1.7} aria-hidden="true" />
            <span className={styles.searchTriggerText}>Buscar no sistema…</span>
          </button>

          <div className={`${styles.topbarActions} topbar-actions`}>
            <button
              type="button"
              className={`${styles.topbarIconBtn} ${styles.mobileSearchBtn}`}
              onClick={() => setSearchOpen(true)}
              aria-label="Buscar no sistema"
              title="Buscar no sistema"
            >
              <Search size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
            {topbarActions}
          </div>
        </header>

        <main className={`${styles.mainContent} main-content`} id="main-content">
          {children}
        </main>
        </div>
      </div>

      <AssistenteIA />

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        navigation={navGroups}
        onNavigate={selectView}
      />
    </div>
  );
}

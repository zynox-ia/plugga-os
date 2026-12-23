"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, Settings } from "lucide-react";
import Link from "next/link";

import { tempoCurto } from "../lib/notificacoes";
import styles from "./shell-figma.module.css";
import { useCaixaDeNotificacoes } from "./use-caixa-de-notificacoes";

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const { caixa, falhou, atualizar, ler } = useCaixaDeNotificacoes();
  const container = useRef<HTMLDivElement>(null);

  const items = caixa?.itens ?? [];
  const unreadCount = caixa?.naoLidas ?? 0;

  useEffect(() => {
    if (!open) return;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function alternar() {
    if (!open) atualizar();
    setOpen(!open);
  }

  return (
    <div className={`${styles.popoverWrap} ${styles.notifWrap} notifications-menu`} ref={container}>
      <button
        className={styles.topbarIconBtn}
        type="button"
        onClick={alternar}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={unreadCount > 0 ? `Abrir notificações, ${unreadCount} ${unreadCount === 1 ? "não lida" : "não lidas"}` : "Abrir notificações"}
        title="Notificações"
      >
        <Bell size={18} strokeWidth={1.7} aria-hidden="true" />
        {unreadCount > 0 ? <span className={styles.notifDot} aria-hidden="true" /> : null}
      </button>

      {open ? (
        <div
          className={`${styles.popoverPanel} ${styles.notifPanel}`}
          role="menu"
          aria-label="Notificações"
        >
          <div className={styles.notifHeader}>
            <div>
              <strong className={styles.notifTitle}>Notificações</strong>
              <span className={styles.notifSub}>
                {!caixa
                  ? falhou ? "Sem resposta do sistema" : "Carregando…"
                  : unreadCount > 0
                    ? `${unreadCount} ${unreadCount === 1 ? "nova atualização" : "novas atualizações"}`
                    : items.length === 0 ? "Tudo em dia" : "Todas lidas"}
              </span>
            </div>
            {unreadCount > 0 ? (
              <button
                type="button"
                className={styles.notifMarkAllBtn}
                onClick={() => ler()}
              >
                Marcar todas como lidas
              </button>
            ) : null}
          </div>

          {items.length > 0 ? (
            <div className={styles.notifList}>
              {items.map((notification) => (
                <Link
                  className={styles.notifItem}
                  role="menuitem"
                  key={notification.id}
                  href={notification.link}
                  onClick={() => {
                    if (!notification.lida) ler([notification.id]);
                    setOpen(false);
                  }}
                >
                  <span
                    className={`${styles.notifItemDot}${notification.lida ? "" : ` ${styles.notifItemDotUnread}`}`}
                    aria-hidden="true"
                  />
                  <span className={styles.notifItemBody}>
                    <strong className={styles.notifItemTitle}>{notification.titulo}{notification.lida ? null : <span className={styles.notifSoLeitor}>, não lida</span>}</strong>
                    <small className={styles.notifItemDetail} title={notification.texto}>{notification.texto}</small>
                  </span>
                  <time className={styles.notifItemTime} dateTime={notification.em}>{tempoCurto(notification.em)}</time>
                </Link>
              ))}
            </div>
          ) : (
            <div className={styles.notifEmpty}>
              <Bell size={20} strokeWidth={1.6} aria-hidden="true" />
              <span>{!caixa && falhou ? "Não foi possível carregar as notificações." : "Nenhuma notificação por aqui."}</span>
            </div>
          )}
          <Link className={styles.notifPreferencias} href="/configuracoes?aba=notificacoes" onClick={() => setOpen(false)}>
            <Settings size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            Escolher o que recebo
          </Link>
        </div>
      ) : null}
    </div>
  );
}

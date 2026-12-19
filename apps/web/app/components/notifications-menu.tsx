"use client";

import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";

import styles from "./shell-figma.module.css";

type NotificationEntry = {
  title: string;
  detail: string;
  time: string;
  unread: boolean;
};

const INITIAL_NOTIFICATIONS: NotificationEntry[] = [
  { title: "Aprovação pendente", detail: "2 fechamentos aguardam revisão", time: "agora", unread: true },
  { title: "Integração concluída", detail: "Sincronização Bitrix finalizada", time: "18 min", unread: true },
  { title: "Job executado", detail: "Reativação de clientes atualizada", time: "1 h", unread: false },
];

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationEntry[]>(INITIAL_NOTIFICATIONS);
  const container = useRef<HTMLDivElement>(null);

  const unreadCount = items.filter((item) => item.unread).length;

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

  function markAllRead() {
    setItems([]);
  }

  return (
    <div className={`${styles.popoverWrap} notifications-menu`} ref={container}>
      <button
        className={styles.topbarIconBtn}
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Abrir notificações"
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
                {items.length === 0
                  ? "Tudo em dia"
                  : unreadCount > 0
                    ? `${unreadCount} ${unreadCount === 1 ? "nova atualização" : "novas atualizações"}`
                    : "Todas lidas"}
              </span>
            </div>
            {items.length > 0 ? (
              <button
                type="button"
                className={styles.notifMarkAllBtn}
                onClick={markAllRead}
              >
                Marcar todas como lidas
              </button>
            ) : null}
          </div>

          {items.length > 0 ? (
            <div className={styles.notifList}>
              {items.map((notification) => (
                <button
                  className={styles.notifItem}
                  type="button"
                  role="menuitem"
                  key={notification.title}
                  onClick={() =>
                    setItems((prev) =>
                      prev.map((entry) =>
                        entry.title === notification.title ? { ...entry, unread: false } : entry,
                      ),
                    )
                  }
                >
                  <span
                    className={`${styles.notifItemDot}${notification.unread ? ` ${styles.notifItemDotUnread}` : ""}`}
                    aria-hidden="true"
                  />
                  <span className={styles.notifItemBody}>
                    <strong className={styles.notifItemTitle}>{notification.title}</strong>
                    <small className={styles.notifItemDetail}>{notification.detail}</small>
                  </span>
                  <time className={styles.notifItemTime}>{notification.time}</time>
                </button>
              ))}
            </div>
          ) : (
            <div className={styles.notifEmpty}>
              <Bell size={20} strokeWidth={1.6} aria-hidden="true" />
              <span>Nenhuma notificação por aqui.</span>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

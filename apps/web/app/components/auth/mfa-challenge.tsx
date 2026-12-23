"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { ArrowRight, Check, CircleAlert, Info, ShieldCheck } from "lucide-react";

import { mfaRequest, MfaError } from "../../lib/mfa-client";
import { safeRedirect } from "../../lib/safe-redirect";
import { Mascara } from "../entrada";
import styles from "./acesso.module.css";

const OTP_LENGTH = 6;

export function MfaChallenge({ redirectTo }: { redirectTo?: string }) {
  const router = useRouter();
  const [challenge, setChallenge] = useState<{ pending: boolean; expiresAt: string | null } | null>(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    let active = true;
    mfaRequest<{ pending: boolean; expiresAt: string | null }>("challenge")
      .then((value) => {
        if (active) setChallenge(value);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Tente novamente.");
      });
    return () => {
      active = false;
    };
  }, [reload]);

  useEffect(() => {
    if (!challenge?.pending || !challenge.expiresAt) return;
    const timer = setTimeout(
      () => setChallenge({ pending: false, expiresAt: null }),
      Math.max(0, Date.parse(challenge.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [challenge]);

  const digits = Array.from({ length: OTP_LENGTH }, (_, idx) => code[idx] ?? "");

  function handleOtpChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      setCode(next.join("").slice(0, OTP_LENGTH));
      return;
    }

    if (cleaned.length > 1) {
      const merged = cleaned.slice(0, OTP_LENGTH);
      setCode(merged);
      const focusIdx = Math.min(merged.length, OTP_LENGTH - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setCode(next.join("").slice(0, OTP_LENGTH));
    if (index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = "";
      setCode(next.join(""));
      otpRefs.current[index - 1]?.focus();
      event.preventDefault();
    } else if (event.key === "ArrowLeft" && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text").trim();
    if (!pasted) return;
    event.preventDefault();
    if (/^[0-9\s]+$/.test(pasted)) {
      const cleaned = pasted.replace(/\D/g, "").slice(0, OTP_LENGTH);
      setCode(cleaned);
      const focusIdx = Math.min(cleaned.length, OTP_LENGTH - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    // Se a pessoa colou um código de recuperação (ex.: ABCD-EFGH-IJKL), muda
    // automaticamente para o modo de recuperação sem perder o texto.
    setRecoveryMode(true);
    setCode(pasted);
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await mfaRequest("verify", { code: code.trim() });
      setCode("");
      router.replace(safeRedirect(redirectTo));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tente novamente.");
      if (err instanceof MfaError && err.status === 401) setReload((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setError("");
    try {
      await mfaRequest("cancel", {});
      setCode("");
      router.replace("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`${styles.formContainer} ${styles.formContainerCentered}`}>
      <div className={`${styles.iconBadge} auth-brand-header`} aria-hidden="true">
        <ShieldCheck size={22} strokeWidth={1.8} />
      </div>

      <div className={`${styles.headerGroup} ${styles.headerGroupCentered}`}>
        <h1 className={`${styles.title} auth-form-title`}>
          <Mascara>Confirme seu acesso</Mascara>
        </h1>
        <p className={`${styles.subtitle} auth-form-subtitle`}>
          <Mascara>Sua conta tem verificação em duas etapas.</Mascara>
        </p>
      </div>

      {error ? (
        <p className={`${styles.alertError} auth-error-msg auth-error`} role="alert">
          <span className={styles.alertIcon} aria-hidden="true">
            <CircleAlert size={16} strokeWidth={2} />
          </span>
          <span>{error}</span>
        </p>
      ) : null}

      {!challenge ? (
        <>
          {!error ? (
            <p className={styles.subtitle} role="status">
              Verificando solicitação…
            </p>
          ) : (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setError("");
                setReload((value) => value + 1);
              }}
            >
              Tentar novamente
            </button>
          )}
        </>
      ) : !challenge.pending ? (
        <div className={`${styles.form} ${styles.formCompact}`}>
          <div className={styles.alertNeutral} role="status">
            <span className={styles.alertIcon} aria-hidden="true">
              <Info size={20} strokeWidth={1.7} />
            </span>
            <span>O prazo para confirmar terminou ou não há um login pendente.</span>
          </div>
          <Link href="/login" className={`${styles.primaryButton} auth-pill-submit`}>
            <span>Entrar novamente</span>
            <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <form onSubmit={verify} className={`${styles.form} ${styles.formCompact} auth-form-fields`}>
          {!recoveryMode ? (
            <div className={`${styles.otpSection} auth-pill-field`}>
              <span className={`${styles.otpLabel} auth-pill-label`} id="mfa-otp-label">
                Código do aplicativo
              </span>
              <div className={styles.otpGrid} role="group" aria-labelledby="mfa-otp-label">
                {digits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      otpRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={index === 0 ? "one-time-code" : "off"}
                    maxLength={OTP_LENGTH}
                    disabled={busy}
                    aria-label={`Dígito ${index + 1} de ${OTP_LENGTH}`}
                    className={`${styles.otpCell}${digit ? ` ${styles.otpCellFilled}` : ""} auth-pill-input`}
                    value={digit}
                    onChange={(event) => handleOtpChange(index, event.target.value)}
                    onKeyDown={(event) => handleOtpKeyDown(index, event)}
                    onPaste={handleOtpPaste}
                  />
                ))}
              </div>
              <p className={styles.otpHint}>
                Digite os 6 dígitos exibidos no seu aplicativo autenticador.
              </p>
              <button
                type="button"
                className={styles.otpModeToggle}
                onClick={() => {
                  setRecoveryMode(true);
                  setCode("");
                }}
              >
                Usar código de recuperação
              </button>
            </div>
          ) : (
            <div className={`${styles.field} auth-pill-field`}>
              <label className={`${styles.label} auth-pill-label`} htmlFor="mfa-recovery-input">
                Código de recuperação
              </label>
              <div className={styles.inputBox}>
                <input
                  id="mfa-recovery-input"
                  type="text"
                  name="code"
                  className={`${styles.input} auth-pill-input`}
                  placeholder="ABCD-EFGH-IJKL"
                  autoComplete="one-time-code"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={40}
                  required
                  disabled={busy}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </div>
              <button
                type="button"
                className={styles.otpModeToggle}
                onClick={() => {
                  setRecoveryMode(false);
                  setCode("");
                }}
              >
                Voltar para os 6 dígitos do aplicativo
              </button>
            </div>
          )}

          <div className={styles.buttonStack}>
            <button type="submit" className={`${styles.primaryButton} auth-pill-submit`} disabled={busy}>
              <Check size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>{busy ? "Confirmando…" : "Confirmar e entrar"}</span>
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => void cancel()}
            >
              Cancelar acesso
            </button>
          </div>

          <p className={`${styles.mfaFooterNote} auth-card-footer`}>
            Perdeu o app e os códigos? Peça a um Desenvolvedor da equipe a recuperação da conta.
            Redefinir a senha não remove esta proteção.
          </p>
        </form>
      )}
    </div>
  );
}

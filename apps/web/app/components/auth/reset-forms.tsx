"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  MailCheck,
} from "lucide-react";

import { Mascara } from "../entrada";
import styles from "./acesso.module.css";

const MIN_PASSWORD_LENGTH = 12;

/**
 * Requests a reset link by e-mail. The API always returns 200 for this
 * endpoint (never reveals whether the address is registered), so the UI shows
 * the same generic confirmation regardless of the outcome.
 */
export function ResetRequestForm() {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) {
    return (
      <div className={`${styles.formContainer} ${styles.formContainerCentered}`}>
        <div className={`${styles.iconBadge} auth-brand-header`} aria-hidden="true">
          <MailCheck size={22} strokeWidth={1.8} />
        </div>
        <div className={`${styles.headerGroup} ${styles.headerGroupCentered}`}>
          <h1 className={`${styles.title} auth-form-title`}>
            <Mascara>Confira seu e-mail</Mascara>
          </h1>
          <p className={`${styles.subtitle} auth-form-subtitle auth-reset-status auth-success`} role="status">
            Se o e-mail estiver cadastrado, você vai receber um link para criar uma nova senha.
          </p>
        </div>
        <Link href="/login" className={`${styles.primaryButton} auth-pill-submit`}>
          <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" />
          <span>Voltar para o login</span>
        </Link>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const response = await fetch("/api/auth/reset/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (response.ok) {
        setDone(true);
        return;
      }
      setError("Não foi possível processar o pedido agora. Tente novamente.");
    } catch {
      setError("Não foi possível conectar ao servidor. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={`${styles.formContainer} ${styles.formContainerCentered}`}>
      <div className={`${styles.iconBadge} auth-brand-header`} aria-hidden="true">
        <KeyRound size={22} strokeWidth={1.8} />
      </div>
      <div className={`${styles.headerGroup} ${styles.headerGroupCentered}`}>
        <h1 className={`${styles.title} auth-form-title`}>
          <Mascara>Esqueci minha senha</Mascara>
        </h1>
        <p className={`${styles.subtitle} auth-form-subtitle`}>
          <Mascara>Receba um link para criar uma nova senha.</Mascara>
        </p>
      </div>

      <form className={`${styles.form} ${styles.formCompact} auth-form-fields`} onSubmit={handleSubmit}>
        <div className={`${styles.field} auth-pill-field`}>
          <label className={`${styles.label} auth-pill-label`} htmlFor="reset-email-input">
            E-mail
          </label>
          <div className={styles.inputBox}>
            <span className={styles.inputIcon} aria-hidden="true">
              <Mail size={20} strokeWidth={1.6} />
            </span>
            <input
              id="reset-email-input"
              type="email"
              name="email"
              className={`${styles.input} auth-pill-input`}
              placeholder="seu.email@plugga.com.br"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
        </div>

        {error ? (
          <p className={`${styles.alertError} auth-error-msg auth-error`} role="alert">
            <span className={styles.alertIcon} aria-hidden="true">
              <CircleAlert size={16} strokeWidth={2} />
            </span>
            <span>{error}</span>
          </p>
        ) : null}

        <button type="submit" className={`${styles.primaryButton} auth-pill-submit`} disabled={pending}>
          <Mail size={16} strokeWidth={2} aria-hidden="true" />
          <span>{pending ? "Enviando…" : "Enviar link de redefinição"}</span>
        </button>

        <Link href="/login" className={`${styles.backLink} auth-card-footer`}>
          Voltar para o login
        </Link>
      </form>
    </div>
  );
}

export function ResetConfirmForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <div className={`${styles.formContainer} ${styles.formContainerCentered}`}>
        <div className={`${styles.iconBadge} auth-brand-header`} aria-hidden="true">
          <CircleCheck size={22} strokeWidth={1.8} />
        </div>
        <div className={`${styles.headerGroup} ${styles.headerGroupCentered}`}>
          <h1 className={`${styles.title} auth-form-title`}>
            <Mascara>Senha redefinida</Mascara>
          </h1>
          <p className={`${styles.subtitle} auth-form-subtitle auth-reset-status auth-success`} role="status">
            Sua nova senha já está valendo. Use-a para entrar na plataforma.
          </p>
        </div>
        <Link href="/login" className={`${styles.primaryButton} auth-pill-submit`}>
          <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" />
          <span>Ir para o login</span>
        </Link>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldError(null);
    setBannerError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setBannerError(`A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
      return;
    }
    if (password !== confirmPassword) {
      setFieldError("As senhas não coincidem.");
      return;
    }

    setPending(true);
    try {
      const response = await fetch("/api/auth/reset/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });

      if (response.ok) {
        setDone(true);
        return;
      }

      setBannerError("Link inválido ou expirado. Peça uma nova redefinição.");
    } catch {
      setBannerError("Não foi possível conectar ao servidor. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  const isExpiredOrServerError = Boolean(bannerError);

  return (
    <div className={`${styles.formContainer} ${styles.formContainerCentered}`}>
      <div className={`${styles.iconBadge} auth-brand-header`} aria-hidden="true">
        {isExpiredOrServerError ? (
          <CircleAlert size={22} strokeWidth={1.8} />
        ) : (
          <Lock size={22} strokeWidth={1.8} />
        )}
      </div>
      <div className={`${styles.headerGroup} ${styles.headerGroupCentered}`}>
        <h1 className={`${styles.title} auth-form-title`}>
          <Mascara>Redefinir senha</Mascara>
        </h1>
        <p className={`${styles.subtitle} auth-form-subtitle`}>
          <Mascara>Escolha uma nova senha para sua conta.</Mascara>
        </p>
      </div>

      <form className={`${styles.form} ${styles.formCompact} auth-form-fields`} onSubmit={handleSubmit}>
        <div className={styles.fieldsStack}>
          <div className={`${styles.field} auth-pill-field`}>
            <label className={`${styles.label} auth-pill-label`} htmlFor="new-password-input">
              Nova senha
            </label>
            <div className={styles.inputBox}>
              <span className={styles.inputIcon} aria-hidden="true">
                <Lock size={20} strokeWidth={1.6} />
              </span>
              <input
                id="new-password-input"
                type={showPassword ? "text" : "password"}
                name="password"
                className={`${styles.input} auth-pill-input`}
                placeholder={`Mínimo de ${MIN_PASSWORD_LENGTH} caracteres`}
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (fieldError) setFieldError(null);
                }}
              />
              <button
                type="button"
                className={styles.eyeButton}
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Ocultar nova senha" : "Exibir nova senha"}
              >
                {showPassword ? <Eye size={20} strokeWidth={1.6} /> : <EyeOff size={20} strokeWidth={1.6} />}
              </button>
            </div>
          </div>

          <div className={`${styles.field} auth-pill-field`}>
            <label className={`${styles.label} auth-pill-label`} htmlFor="confirm-password-input">
              Confirmar senha
            </label>
            <div className={`${styles.inputBox}${fieldError ? ` ${styles.inputBoxError}` : ""}`}>
              <span className={styles.inputIcon} aria-hidden="true">
                <Lock size={20} strokeWidth={1.6} />
              </span>
              <input
                id="confirm-password-input"
                type={showConfirmPassword ? "text" : "password"}
                name="confirmPassword"
                className={`${styles.input} auth-pill-input`}
                placeholder="Repita a nova senha"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                aria-invalid={fieldError ? true : undefined}
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value);
                  if (fieldError) setFieldError(null);
                }}
              />
              <button
                type="button"
                className={styles.eyeButton}
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? "Ocultar confirmação de senha" : "Exibir confirmação de senha"}
              >
                {showConfirmPassword ? <Eye size={20} strokeWidth={1.6} /> : <EyeOff size={20} strokeWidth={1.6} />}
              </button>
            </div>
            {fieldError ? (
              <p className={`${styles.fieldInlineError} auth-error`} role="alert">
                <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />
                <span>{fieldError}</span>
              </p>
            ) : null}
          </div>
        </div>

        {bannerError ? (
          <p className={`${styles.alertError} auth-error-msg auth-error`} role="alert">
            <span className={styles.alertIcon} aria-hidden="true">
              <CircleAlert size={16} strokeWidth={2} />
            </span>
            <span>{bannerError}</span>
          </p>
        ) : null}

        <button type="submit" className={`${styles.primaryButton} auth-pill-submit`} disabled={pending}>
          <KeyRound size={16} strokeWidth={2} aria-hidden="true" />
          <span>{pending ? "Confirmando…" : "Redefinir senha"}</span>
        </button>

        <Link href="/login" className={`${styles.backLink} auth-card-footer`}>
          Voltar para o login
        </Link>
      </form>
    </div>
  );
}

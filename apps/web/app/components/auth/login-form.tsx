"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Eye,
  EyeOff,
  Lock,
  Mail,
} from "lucide-react";

import { googleLoginErrorMessage, type GoogleLoginErrorCode } from "@plugga/shared";

import type { GoogleAuthConfig } from "../../lib/google";
import { safeRedirect } from "../../lib/safe-redirect";
import { Mascara } from "../entrada";
import styles from "./acesso.module.css";
import { GoogleSignInButton } from "./google-sign-in-button";

function loginErrorMessage(status: number): string {
  if (status === 429) return "Muitas tentativas. Aguarde um minuto e tente novamente.";
  if (status === 401) return "E-mail ou senha inválidos.";
  return "Não foi possível entrar. Verifique os dados e tente novamente.";
}

export function LoginForm({
  redirectTo,
  google,
  googleError,
}: {
  redirectTo?: string;
  /** Ausente quando o login Google está desligado ou mal configurado. */
  google?: GoogleAuthConfig | null;
  googleError?: GoogleLoginErrorCode | null;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, rememberMe }),
      });

      if (response.ok) {
        const result: unknown = await response.json();
        const requiresMfa =
          result !== null &&
          typeof result === "object" &&
          "requiresMfa" in result &&
          result.requiresMfa === true;
        if (requiresMfa) {
          router.push(`/auth/mfa?redirectTo=${encodeURIComponent(safeRedirect(redirectTo))}`);
          return;
        }
        router.push(safeRedirect(redirectTo));
        router.refresh();
        return;
      }

      setError(loginErrorMessage(response.status));
    } catch {
      setError("Não foi possível conectar ao servidor. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  const displayError = error ?? (googleError ? googleLoginErrorMessage(googleError) : null);

  return (
    <div className={styles.formContainer}>
      <div className={styles.headerGroup}>
        <h1 className={`${styles.title} auth-form-title`}>
          <Mascara>Acessar a plataforma</Mascara>
        </h1>
        <p className={`${styles.subtitle} auth-form-subtitle`}>
          <Mascara>Digite seus dados para gerenciar a operação.</Mascara>
        </p>
      </div>

      <form className={`${styles.form} auth-form-fields`} method="post" onSubmit={handleSubmit}>
        <div className={styles.fieldsStack}>
          <div className={`${styles.field} auth-pill-field`}>
            <div className={styles.labelRow}>
              <label className={`${styles.label} auth-pill-label`} htmlFor="email-input">
                E-mail
              </label>
            </div>
            <div className={styles.inputBox}>
              <span className={styles.inputIcon} aria-hidden="true">
                <Mail size={20} strokeWidth={1.6} />
              </span>
              <input
                id="email-input"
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

          <div className={`${styles.field} auth-pill-field`}>
            <div className={styles.labelRow}>
              <label className={`${styles.label} auth-pill-label`} htmlFor="password-input">
                Senha
              </label>
              <a href="/auth/reset" className={styles.forgotLinkMobile}>
                Esqueceu a senha?
              </a>
            </div>
            <div className={styles.inputBox}>
              <span className={styles.inputIcon} aria-hidden="true">
                <Lock size={20} strokeWidth={1.6} />
              </span>
              <input
                id="password-input"
                type={showPassword ? "text" : "password"}
                name="password"
                className={`${styles.input} auth-pill-input`}
                placeholder="Digite sua senha"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className={styles.eyeButton}
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Ocultar senha" : "Exibir senha"}
              >
                {showPassword ? <Eye size={20} strokeWidth={1.6} /> : <EyeOff size={20} strokeWidth={1.6} />}
              </button>
            </div>
          </div>

          <div className={`${styles.optionsRow} auth-pill-options`}>
            <label className={styles.checkboxLabel}>
              <span className={styles.checkboxWrap}>
                <input
                  type="checkbox"
                  className={styles.checkboxNative}
                  checked={rememberMe}
                  onChange={(event) => setRememberMe(event.target.checked)}
                />
                <span className={styles.checkboxBox} aria-hidden="true">
                  {rememberMe ? <Check size={10} strokeWidth={3} /> : null}
                </span>
              </span>
              <span>Mantenha-me conectado</span>
            </label>
            <a href="/auth/reset" className={styles.forgotLinkDesktop}>
              Esqueceu a senha?
            </a>
          </div>
        </div>

        {/* A recusa do Google chega pela URL (`?googleError=`), já reduzida a um
            código enumerado pelo servidor — nenhum e-mail, `sub` ou mensagem
            interna atravessa. Uma tentativa de senha em seguida sobrepõe a
            mensagem, que é a ordem que a pessoa espera. */}
        {displayError ? (
          <p className={`${styles.alertError} auth-error-msg`} role="alert">
            <span className={styles.alertIcon} aria-hidden="true">
              <CircleAlert size={16} strokeWidth={2} />
            </span>
            <span>{displayError}</span>
          </p>
        ) : null}

        <button type="submit" className={`${styles.primaryButton} auth-pill-submit`} disabled={pending}>
          <span>{pending ? "Entrando…" : "Fazer login"}</span>
          <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
        </button>

        <p className={`${styles.legalNotice} auth-legal-notice`}>
          Ao continuar, você concorda com os{" "}
          <a className={styles.legalLink} href="/termos">
            Termos de uso
          </a>{" "}
          e a{" "}
          <a className={styles.legalLink} href="/privacidade">
            Política de privacidade
          </a>
          .
        </p>
      </form>

      {/* O separador "ou" mora dentro do botão, não aqui: sem Google
          configurado ele não aparece, e se o script do Google for bloqueado os
          dois somem juntos. Anunciar uma alternativa que não existe é pior do
          que não anunciar nada. */}
      {google ? (
        <GoogleSignInButton
          clientId={google.clientId}
          loginUri={google.loginUri}
          redirectTo={redirectTo}
          rememberMe={rememberMe}
        />
      ) : null}
    </div>
  );
}

import { describe, expect, it } from "vitest";

import { validateEnvironment } from "./environment";

const localDatabaseUrl =
  "postgresql://plugga_os:local_only_change_me@localhost:55432/plugga_os?schema=public";
const sessionSecret = "local_only_session_secret_change_me_please";
// Em produção os valores de exemplo são recusados (T118): estes dois são só
// formatos plausíveis, sem nenhum marcador de exemplo.
const productionDatabaseUrl = "postgresql://plugga_app:Zk3vQ8mWp2Lx9RtN@postgres:5432/plugga_os?schema=public"; // gitleaks:allow (valor fictício de teste)
const productionSessionSecret = "q7Vn2xKd9LmB4tRw8YpC1zHs6JfG3aEu5NoXb0Ti"; // gitleaks:allow (valor fictício de teste)

describe("validateEnvironment", () => {
  it("MFA é opcional e aceita somente chave dedicada base64 canônica de32bytes", () => {
    const base = { NODE_ENV: "development", DATABASE_URL: localDatabaseUrl, AUTH_SESSION_SECRET: sessionSecret };
    for (const value of [undefined, "", "  "]) expect(validateEnvironment({ ...base, MFA_ENCRYPTION_KEY: value }).MFA_ENCRYPTION_KEY).toBeUndefined();
    const key = Buffer.alloc(32, 42).toString("base64");
    expect(validateEnvironment({ ...base, MFA_ENCRYPTION_KEY: key }).MFA_ENCRYPTION_KEY).toBe(key);
    for (const value of ["not-base64", Buffer.alloc(31).toString("base64"), key.replace(/=$/, ""), `${key}\n`]) expect(() => validateEnvironment({ ...base, MFA_ENCRYPTION_KEY: value })).toThrow("MFA_ENCRYPTION_KEY");
  });
  it("accepts the explicit local development configuration", () => {
    const environment = validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL: localDatabaseUrl,
      DEV_AUTH_ENABLED: "true",
      AUTH_SESSION_SECRET: sessionSecret,
    });

    expect(environment.DEV_AUTH_ENABLED).toBe(true);
    expect(environment.HOST).toBe("127.0.0.1");
    expect(environment.PORT).toBe(3001);
    expect(environment.EMAIL_PROVIDER).toBe("noop");
    expect(environment.REDIS_URL).toBe("redis://localhost:56379");
    expect(environment.JOBS_ENABLED).toBe(false);
    expect(environment.JOBS_WORKER_CONCURRENCY).toBe(1);
    expect(environment.EMAIL_FROM_ADDRESS).toBe("no-reply@plugga.local");
  });

  it("keeps Google login off by default", () => {
    const environment = validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL: localDatabaseUrl,
      AUTH_SESSION_SECRET: sessionSecret,
    });

    expect(environment.GOOGLE_AUTH_ENABLED).toBe(false);
    expect(environment.GOOGLE_OIDC_CLIENT_ID).toBeUndefined();
  });

  it("boots when Compose passes the Google variables as empty strings", () => {
    // `${GOOGLE_OIDC_CLIENT_ID:-}` no compose entrega a variável DEFINIDA e
    // VAZIA ao contêiner — não ausente. É o estado de todo ambiente que ainda
    // não usa o recurso, incluindo a produção no dia da etapa 1 do rollout.
    // Sem tratar vazio como ausente, a API recusava subir justamente ali, e a
    // CI não pegava porque lá as variáveis estão sempre preenchidas.
    const environment = validateEnvironment({
      NODE_ENV: "production",
      DATABASE_URL: productionDatabaseUrl,
      AUTH_SESSION_SECRET: productionSessionSecret,
      GOOGLE_AUTH_ENABLED: "false",
      GOOGLE_OIDC_CLIENT_ID: "",
      GOOGLE_LOGIN_URI: "",
    });

    expect(environment.GOOGLE_AUTH_ENABLED).toBe(false);
    expect(environment.GOOGLE_OIDC_CLIENT_ID).toBeUndefined();
    expect(environment.GOOGLE_LOGIN_URI).toBeUndefined();
  });

  it("still refuses an empty client id when the flag is on", () => {
    // Tratar vazio como ausente não pode virar uma porta para ligar o recurso
    // pela metade: a exigência continua valendo quando a flag está ligada.
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        GOOGLE_AUTH_ENABLED: "true",
        GOOGLE_OIDC_CLIENT_ID: "",
        GOOGLE_LOGIN_URI: "",
      }),
    ).toThrow(/GOOGLE_OIDC_CLIENT_ID is required/);
  });

  it("refuses to enable Google login without an audience to verify against", () => {
    // Sem client ID o verificador não teria contra o que comparar `aud`, e
    // subir assim seria pior do que não ter o recurso.
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        GOOGLE_AUTH_ENABLED: "true",
      }),
    ).toThrow(/GOOGLE_OIDC_CLIENT_ID is required/);
  });

  it("accepts Google login once the client id is present", () => {
    const environment = validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL: localDatabaseUrl,
      AUTH_SESSION_SECRET: sessionSecret,
      GOOGLE_AUTH_ENABLED: "true",
      GOOGLE_OIDC_CLIENT_ID: "123456.apps.googleusercontent.com",
      GOOGLE_LOGIN_URI: "http://localhost:3000/api/auth/google/callback",
    });

    expect(environment.GOOGLE_AUTH_ENABLED).toBe(true);
    expect(environment.GOOGLE_OIDC_CLIENT_ID).toBe("123456.apps.googleusercontent.com");
  });

  it("refuses to enable Google login without the callback URI", () => {
    // Esquecer esta variável fazia o botão sumir da tela sem nada reclamar —
    // e o plano fechou que o boot tem de recusar, não degradar em silêncio.
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        GOOGLE_AUTH_ENABLED: "true",
        GOOGLE_OIDC_CLIENT_ID: "123456.apps.googleusercontent.com",
      }),
    ).toThrow(/GOOGLE_LOGIN_URI is required/);
  });

  it("refuses a production callback that lives outside the app's own origin", () => {
    // Callback e origem divergentes é a falha operacional número um do fluxo:
    // o cookie double-submit não acompanha o POST e toda tentativa vira
    // "conta não autorizada", com token e audiência corretos.
    expect(() =>
      validateEnvironment({
        NODE_ENV: "production",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        AUTH_APP_BASE_URL: "https://os.plugga.app.br",
        GOOGLE_AUTH_ENABLED: "true",
        GOOGLE_OIDC_CLIENT_ID: "123456.apps.googleusercontent.com",
        GOOGLE_LOGIN_URI: "https://outro-dominio.example/api/auth/google/callback",
      }),
    ).toThrow(/must share the origin of AUTH_APP_BASE_URL/);
  });

  it("accepts a production callback on the app's own origin", () => {
    const environment = validateEnvironment({
      NODE_ENV: "production",
      DATABASE_URL: productionDatabaseUrl,
      AUTH_SESSION_SECRET: productionSessionSecret,
      AUTH_APP_BASE_URL: "https://os.plugga.app.br",
      GOOGLE_AUTH_ENABLED: "true",
      GOOGLE_OIDC_CLIENT_ID: "123456.apps.googleusercontent.com",
      GOOGLE_LOGIN_URI: "https://os.plugga.app.br/api/auth/google/callback",
    });

    expect(environment.GOOGLE_LOGIN_URI).toBe(
      "https://os.plugga.app.br/api/auth/google/callback",
    );
  });

  it("rejects a plaintext Google callback outside localhost", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        GOOGLE_AUTH_ENABLED: "true",
        GOOGLE_OIDC_CLIENT_ID: "123456.apps.googleusercontent.com",
        GOOGLE_LOGIN_URI: "http://os.plugga.app.br/api/auth/google/callback",
      }),
    ).toThrow(/GOOGLE_LOGIN_URI must use https/);
  });

  it("rejects a Google callback that is not an absolute URL", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        GOOGLE_LOGIN_URI: "/api/auth/google/callback",
      }),
    ).toThrow(/GOOGLE_LOGIN_URI/);
  });

  it("requires a Brevo API key when EMAIL_PROVIDER=brevo", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        EMAIL_PROVIDER: "brevo",
      }),
    ).toThrow(/BREVO_API_KEY is required/);
  });

  it("accepts the brevo provider once a key is present", () => {
    const environment = validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL: localDatabaseUrl,
      AUTH_SESSION_SECRET: sessionSecret,
      EMAIL_PROVIDER: "brevo",
      BREVO_API_KEY: "client-key",
    });

    expect(environment.EMAIL_PROVIDER).toBe("brevo");
    expect(environment.BREVO_API_KEY).toBe("client-key");
  });

  const comProvedor = (variaveis: Record<string, string>) =>
    validateEnvironment({ NODE_ENV: "development", DATABASE_URL: localDatabaseUrl, AUTH_SESSION_SECRET: sessionSecret, ...variaveis });

  it("requires a Resend API key when EMAIL_PROVIDER=resend", () => {
    expect(() => comProvedor({ EMAIL_PROVIDER: "resend" })).toThrow(/RESEND_API_KEY is required/);
    expect(() => comProvedor({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "" })).toThrow(/RESEND_API_KEY is required/);
  });

  it("accepts the resend provider once a key is present, without a Brevo key", () => {
    // O compose entrega a chave que ninguém preencheu como string vazia.
    const environment = comProvedor({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_sintetica", BREVO_API_KEY: "" });

    expect(environment.EMAIL_PROVIDER).toBe("resend");
    expect(environment.RESEND_API_KEY).toBe("re_sintetica");
    expect(environment.BREVO_API_KEY).toBeUndefined();
  });

  it("boots without any e-mail key when compose passes them empty", () => {
    for (const provider of ["noop", "brevo"]) {
      const variaveis = { EMAIL_PROVIDER: provider, RESEND_API_KEY: "", BREVO_API_KEY: provider === "brevo" ? "client-key" : "" };
      expect(comProvedor(variaveis).RESEND_API_KEY).toBeUndefined();
    }
  });

  it("uses an explicitly configured network bind address", () => {
    const environment = validateEnvironment({
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      DATABASE_URL: localDatabaseUrl,
      DEV_AUTH_ENABLED: "false",
      AUTH_SESSION_SECRET: sessionSecret,
    });

    expect(environment.HOST).toBe("0.0.0.0");
  });

  it("rejects development authentication in production", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "production",
        DATABASE_URL: localDatabaseUrl,
        DEV_AUTH_ENABLED: "true",
        AUTH_SESSION_SECRET: sessionSecret,
      }),
    ).toThrow("development authentication cannot be enabled in production");
  });

  it("rejects a non-local database host", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://placeholder:placeholder@db.example.invalid/plugga_os",
        DEV_AUTH_ENABLED: "false",
        AUTH_SESSION_SECRET: sessionSecret,
      }),
    ).toThrow("Block A only permits a local PostgreSQL host");
  });

  it("rejects the loopback PostgreSQL port reserved for the Production tunnel", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL:
          "postgresql://plugga_os:local_only_change_me@localhost:5432/plugga_os?schema=public",
        AUTH_SESSION_SECRET: sessionSecret,
      }),
    ).toThrow(/reserved for the Production SSH tunnel/);
  });

  it("rejects a non-local Redis host", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        REDIS_URL: "redis://redis.example.invalid:6379",
      }),
    ).toThrow("Block B only permits a local Redis host");
  });

  it("rejects a Redis URL with a wrong protocol", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        REDIS_URL: "http://localhost:6379",
      }),
    ).toThrow("REDIS_URL must use the redis:// or rediss:// protocol");
  });

  it("rejects the loopback Redis port reserved for the Production tunnel", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        REDIS_URL: "redis://127.0.0.1:6379",
      }),
    ).toThrow(/reserved for the Production SSH tunnel/);
  });

  it("rejects loopback object storage ports reserved for Production tunnels", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "test",
        DATABASE_URL:
          "postgresql://plugga_os_test:local_test_only@localhost:55433/plugga_os_test?schema=public",
        AUTH_SESSION_SECRET: sessionSecret,
        STORAGE_ENDPOINT: "http://127.0.0.1:9000",
      }),
    ).toThrow(/STORAGE_ENDPOINT uses a loopback port reserved/);
  });

  it("accepts an explicit local Redis URL and jobs settings", () => {
    const environment = validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL: localDatabaseUrl,
      AUTH_SESSION_SECRET: sessionSecret,
      REDIS_URL: "redis://127.0.0.1:6380",
      JOBS_ENABLED: "true",
      JOBS_WORKER_CONCURRENCY: "4",
    });

    expect(environment.REDIS_URL).toBe("redis://127.0.0.1:6380");
    expect(environment.JOBS_ENABLED).toBe(true);
    expect(environment.JOBS_WORKER_CONCURRENCY).toBe(4);
  });

  it("requires a session secret of sufficient length", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        DEV_AUTH_ENABLED: "false",
        AUTH_SESSION_SECRET: "too-short",
      }),
    ).toThrow(/AUTH_SESSION_SECRET/);
  });

  it("treats the Bitrix credential as optional and defaults the page size", () => {
    const environment = validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL: localDatabaseUrl,
      AUTH_SESSION_SECRET: sessionSecret,
    });

    expect(environment.BITRIX_WEBHOOK_URL).toBeUndefined();
    expect(environment.BITRIX_OPM_ENTITY_TYPE_ID).toBeUndefined();
    expect(environment.BITRIX_IMPORT_PAGE_SIZE).toBe(50);
  });

  it("accepts a Bitrix REST webhook over https", () => {
    const environment = validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL: localDatabaseUrl,
      AUTH_SESSION_SECRET: sessionSecret,
      BITRIX_WEBHOOK_URL: "https://portal.bitrix24.com/rest/1/token/",
      BITRIX_OPM_ENTITY_TYPE_ID: "1032",
    });

    expect(environment.BITRIX_OPM_ENTITY_TYPE_ID).toBe(1032);
  });

  it("rejects a Bitrix webhook sent over plaintext http", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        BITRIX_WEBHOOK_URL: "http://portal.bitrix24.com/rest/1/token/",
      }),
    ).toThrow(/BITRIX_WEBHOOK_URL must use https/);
  });

  it("rejects a URL that is not a Bitrix REST webhook", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        BITRIX_WEBHOOK_URL: "https://portal.bitrix24.com/not-a-webhook/",
      }),
    ).toThrow(/BITRIX_WEBHOOK_URL/);
  });

  it("rejects a page size above the Bitrix per-page cap", () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: localDatabaseUrl,
        AUTH_SESSION_SECRET: sessionSecret,
        BITRIX_IMPORT_PAGE_SIZE: "500",
      }),
    ).toThrow(/BITRIX_IMPORT_PAGE_SIZE/);
  });

  it("ROUTE_GUARD_MODE é enforce por padrão, aceita warn e recusa qualquer outro valor", () => {
    const base = { NODE_ENV: "development", DATABASE_URL: localDatabaseUrl, AUTH_SESSION_SECRET: sessionSecret };

    expect(validateEnvironment(base).ROUTE_GUARD_MODE).toBe("enforce");
    expect(validateEnvironment({ ...base, ROUTE_GUARD_MODE: "warn" }).ROUTE_GUARD_MODE).toBe("warn");
    expect(() => validateEnvironment({ ...base, ROUTE_GUARD_MODE: "off" })).toThrow(/ROUTE_GUARD_MODE/);
  });
});

describe("variáveis de integração (T196)", () => {
  const base = {
    DATABASE_URL: "postgresql://u:p@localhost:55432/db?schema=public",
    AUTH_SESSION_SECRET: "x".repeat(32),
    NODE_ENV: "test",
  };

  it("recusa SECRETS_ENCRYPTION_KEY que não decodifica para 32 bytes", () => {
    expect(() => validateEnvironment({ ...base, SECRETS_ENCRYPTION_KEY: "curta" })).toThrow(/SECRETS_ENCRYPTION_KEY/);
  });

  it("aceita 32 bytes em base64 e trata vazio como ausente", () => {
    const chave = Buffer.alloc(32, 7).toString("base64");
    expect(validateEnvironment({ ...base, SECRETS_ENCRYPTION_KEY: chave }).SECRETS_ENCRYPTION_KEY).toBe(chave);
    expect(validateEnvironment({ ...base, SECRETS_ENCRYPTION_KEY: "" }).SECRETS_ENCRYPTION_KEY).toBeUndefined();
  });
});

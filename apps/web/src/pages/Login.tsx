import { PASSWORD_MIN, passwordProblems } from "@familia/shared";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, ErrorText, Field, Input, Segmented, cx } from "../components/ui";
import { signIn, signUp } from "../lib/auth";

export function Login({ subtitle }: { subtitle?: string }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const problems = passwordProblems(password, email);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === "up" && problems.length) {
      setError("A palavra-passe ainda não cumpre as regras abaixo");
      return;
    }
    setPending(true);
    const r =
      mode === "in"
        ? await signIn.email({ email, password })
        : await signUp.email({ email, password, name: name.trim() || email.split("@")[0] });
    setPending(false);
    if (r.error) setError(translate(r.error.code, r.error.message));
  }

  return (
    <div className="min-h-full grid place-items-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <img src="/favicon.svg" alt="" className="w-12 h-12 mx-auto mb-3" />
          <h1 className="text-2xl font-semibold">Família</h1>
          <p className="text-sm text-muted">{subtitle ?? "A árvore da sua família, construída em conjunto."}</p>
        </div>
        <form onSubmit={submit} className="bg-white rounded-3xl border border-line shadow-sm p-6 space-y-4">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: "in", label: "Entrar" },
              { value: "up", label: "Criar conta" },
            ]}
          />
          {mode === "up" && (
            <Field label="O seu nome">
              <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </Field>
          )}
          <Field label="Email">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </Field>
          <Field label="Palavra-passe">
            <div className="relative">
              <Input
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "in" ? "current-password" : "new-password"}
                className="pr-11"
                required
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 grid place-items-center rounded-lg text-muted hover:text-ink cursor-pointer"
                aria-label={showPw ? "Esconder palavra-passe" : "Mostrar palavra-passe"}
              >
                {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </Field>
          {mode === "up" && <PasswordRules password={password} email={email} />}
          <ErrorText error={error} />
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Um momento…" : mode === "in" ? "Entrar" : "Criar conta"}
          </Button>
        </form>
      </div>
    </div>
  );
}

function translate(code: string | undefined, fallback: string | undefined) {
  const map: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: "Email ou palavra-passe incorretos",
    USER_ALREADY_EXISTS: "Já existe uma conta com este email",
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este email",
    PASSWORD_TOO_SHORT: "A palavra-passe deve ter pelo menos 8 caracteres",
    INVALID_EMAIL: "Email inválido",
  };
  return (code && map[code]) || fallback || "Não foi possível entrar";
}

function PasswordRules({ password, email }: { password: string; email: string }) {
  const problems = passwordProblems(password, email);
  const rules = [
    `Pelo menos ${PASSWORD_MIN} caracteres`,
    "Letras e números",
    "Não pode ser uma palavra-passe comum",
    "Não pode conter o seu email",
  ];
  return (
    <ul className="space-y-1 -mt-1">
      {rules.map((r) => {
        const ok = password.length > 0 && !problems.includes(r);
        return (
          <li key={r} className={cx("flex items-center gap-2 text-xs", ok ? "text-brand" : "text-muted")}>
            {ok ? <Check size={14} /> : <X size={14} className="opacity-50" />}
            {r}
          </li>
        );
      })}
    </ul>
  );
}

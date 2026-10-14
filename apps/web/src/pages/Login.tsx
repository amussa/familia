import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, ErrorText, Field, Input } from "../components/ui";
import { publicApi } from "../lib/api";
import { signIn, signUp } from "../lib/auth";

type Step =
  | { kind: "id" }
  | { kind: "login"; email: string; firstName: string | null }
  | { kind: "signup"; email: string; isPhone: boolean }
  | { kind: "forgot-sent" };

/**
 * Entrar em dois passos, pensado para quem não está habituado a tecnologia:
 * 1) telefone ou email; 2) a senha (se já tem conta) ou nome + senha (se não tem).
 */
export function Login({ banner }: { banner?: ReactNode }) {
  const [step, setStep] = useState<Step>({ kind: "id" });
  const [identifier, setIdentifier] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setPending(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ocorreu um erro");
    } finally {
      setPending(false);
    }
  }

  const back = () => {
    setStep({ kind: "id" });
    setPassword("");
    setError(null);
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (step.kind === "id")
      return run(async () => {
        const r = await publicApi.identify(identifier);
        if (!r.valid) throw new Error("Escreva o seu número de telefone ou o seu email");
        setStep(r.exists ? { kind: "login", email: r.email, firstName: r.firstName } : { kind: "signup", email: r.email, isPhone: r.kind === "phone" });
      });
    if (step.kind === "login")
      return run(async () => {
        const r = await signIn.email({ email: step.email, password, rememberMe: true });
        if (r.error) throw new Error(r.error.status === 429 ? "Demasiadas tentativas. Espere um minuto." : "Senha errada. Tente de novo, ou toque em «Esqueci a senha».");
      });
    if (step.kind === "signup")
      return run(async () => {
        if (!name.trim()) throw new Error("Escreva o seu nome");
        if (!password) throw new Error("Escolha uma senha");
        const r = await signUp.email({ email: step.email, password, name: name.trim() });
        if (r.error) throw new Error(r.error.status === 429 ? "Demasiadas tentativas. Espere um minuto." : "Não foi possível criar a conta. Tente de novo.");
      });
  }

  const pwInput = (autoComplete: string, placeholder?: string) => (
    <div className="relative">
      <Input
        type={showPw ? "text" : "password"}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className="pr-11"
        autoFocus
      />
      <button
        type="button"
        onClick={() => setShowPw((v) => !v)}
        className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 grid place-items-center rounded-lg text-muted hover:text-ink cursor-pointer"
        aria-label={showPw ? "Esconder senha" : "Mostrar senha"}
      >
        {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );

  return (
    <div className="min-h-full grid place-items-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <img src="/favicon.svg" alt="" className="w-12 h-12 mx-auto mb-3" />
          <h1 className="text-2xl font-semibold">Família</h1>
          <p className="text-sm text-muted">A árvore da nossa família, construída em conjunto.</p>
        </div>
        {banner}
        <form onSubmit={submit} className="bg-white rounded-3xl border border-line shadow-sm p-6 space-y-4">
          {step.kind === "id" && (
            <>
              <Field label="O seu telefone ou email">
                <Input
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  autoComplete="username"
                  placeholder="ex.: 84 123 4567"
                  autoFocus
                  required
                />
              </Field>
              <ErrorText error={error} />
              <Button type="submit" className="w-full h-12 text-base" disabled={pending || !identifier.trim()}>
                {pending ? "Um momento…" : "Continuar"}
              </Button>
            </>
          )}

          {step.kind === "login" && (
            <>
              <BackLink onClick={back} label={identifier} />
              <p className="text-lg font-semibold">Olá{step.firstName ? `, ${step.firstName}` : ""}! 👋</p>
              <Field label="A sua senha">{pwInput("current-password")}</Field>
              <ErrorText error={error} />
              <Button type="submit" className="w-full h-12 text-base" disabled={pending || !password}>
                {pending ? "Um momento…" : "Entrar"}
              </Button>
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    await publicApi.requestPassword(identifier);
                    setStep({ kind: "forgot-sent" });
                  })
                }
                className="w-full text-sm text-brand underline underline-offset-2 cursor-pointer"
              >
                Esqueci a senha
              </button>
            </>
          )}

          {step.kind === "signup" && (
            <>
              <BackLink onClick={back} label={identifier} />
              <div>
                <p className="text-lg font-semibold">Bem-vindo/a! 🌳</p>
                <p className="text-sm text-muted">Ainda não tem conta com este {step.isPhone ? "número" : "email"}. Vamos criá-la.</p>
              </div>
              <Field label="O seu nome">
                <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="ex.: Maria Machava" autoFocus />
              </Field>
              <Field label="Escolha uma senha" hint="Qualquer senha serve. Escolha uma fácil de lembrar.">
                {pwInput("new-password")}
              </Field>
              <ErrorText error={error} />
              <Button type="submit" className="w-full h-12 text-base" disabled={pending}>
                {pending ? "Um momento…" : "Criar conta"}
              </Button>
            </>
          )}

          {step.kind === "forgot-sent" && (
            <div className="space-y-4 text-center">
              <p className="text-4xl">📨</p>
              <p className="font-semibold">Pedido enviado</p>
              <p className="text-sm text-muted">
                Avisámos quem gere a família. Vão enviar-lhe um link (por exemplo, por WhatsApp) para escolher uma senha nova.
              </p>
              <Button type="button" variant="secondary" className="w-full" onClick={back}>
                Voltar
              </Button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

function BackLink({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1.5 text-sm text-muted hover:text-ink cursor-pointer">
      <ArrowLeft size={15} /> {label}
    </button>
  );
}

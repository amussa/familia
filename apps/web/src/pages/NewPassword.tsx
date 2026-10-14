import { useMutation, useQuery } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Button, ErrorText, Field, Input } from "../components/ui";
import { publicApi } from "../lib/api";
import { signIn } from "../lib/auth";

/** Página aberta pelo link de nova senha que o dono da família enviou. */
export function NewPassword({ token, onDone }: { token: string; onDone: () => void }) {
  const info = useQuery({ queryKey: ["password-info", token], queryFn: () => publicApi.passwordInfo(token), retry: false });
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const save = useMutation({
    mutationFn: async () => {
      const { email } = await publicApi.setPassword(token, password);
      const r = await signIn.email({ email, password, rememberMe: true });
      if (r.error) throw new Error("A senha foi mudada, mas não foi possível entrar. Tente entrar normalmente.");
    },
    onSuccess: onDone,
  });

  return (
    <div className="min-h-full grid place-items-center p-4">
      <form
        className="w-full max-w-sm bg-white rounded-3xl border border-line shadow-sm p-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (password) save.mutate();
        }}
      >
        <img src="/favicon.svg" alt="" className="w-12 h-12 mx-auto" />
        {info.error ? (
          <>
            <ErrorText error={info.error} />
            <Button type="button" variant="secondary" className="w-full" onClick={onDone}>
              Voltar
            </Button>
          </>
        ) : info.data ? (
          <>
            <div className="text-center">
              <p className="text-lg font-semibold">Olá, {info.data.firstName}! 🔑</p>
              <p className="text-sm text-muted">Escolha uma senha nova para {info.data.identifier}.</p>
            </div>
            <Field label="Senha nova" hint="Qualquer senha serve. Escolha uma fácil de lembrar.">
              <div className="relative">
                <Input type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="pr-11" autoFocus />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 grid place-items-center rounded-lg text-muted hover:text-ink cursor-pointer"
                  aria-label={show ? "Esconder senha" : "Mostrar senha"}
                >
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </Field>
            <ErrorText error={save.error} />
            <Button type="submit" className="w-full h-12 text-base" disabled={save.isPending || !password}>
              {save.isPending ? "Um momento…" : "Guardar e entrar"}
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted text-center">A abrir…</p>
        )}
      </form>
    </div>
  );
}

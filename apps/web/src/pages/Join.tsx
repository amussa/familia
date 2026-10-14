import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Button, ErrorText } from "../components/ui";
import { api, publicApi } from "../lib/api";
import { Login } from "./Login";

/** Mensagem no topo do login quando se chega pelo link da família. */
export function JoinBanner({ token }: { token: string }) {
  const info = useQuery({ queryKey: ["join-info", token], queryFn: () => publicApi.joinInfo(token), retry: false });
  if (info.error) return <div className="mb-4 rounded-2xl bg-danger-soft text-danger p-3 text-sm text-center">{(info.error as Error).message}</div>;
  if (!info.data) return null;
  return (
    <div className="mb-4 rounded-2xl bg-brand-soft text-brand p-4 text-center">
      <p className="text-sm">{info.data.ownerName ?? "A sua família"} convida-o/a para a árvore</p>
      <p className="text-lg font-semibold">{info.data.treeName} 🌳</p>
    </div>
  );
}

/** Com sessão aberta: entra logo na família. */
export function Join({ token, onJoined }: { token: string; onJoined: (treeId: string) => void }) {
  const qc = useQueryClient();
  const join = useMutation({
    mutationFn: () => api.joinTree(token),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["trees"] });
      onJoined(r.treeId);
    },
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => join.mutate(), [token]);

  return (
    <div className="min-h-full grid place-items-center p-4">
      <div className="w-full max-w-sm bg-card rounded-3xl border border-line shadow-sm p-6 text-center space-y-4">
        <img src="/favicon.svg" alt="" className="w-12 h-12 mx-auto" />
        {join.error ? (
          <>
            <ErrorText error={join.error} />
            <Button variant="secondary" onClick={() => onJoined("")}>
              Ir para a minha árvore
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">A entrar na família…</p>
        )}
      </div>
    </div>
  );
}

export { Login };

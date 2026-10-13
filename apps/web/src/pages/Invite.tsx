import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Button, ErrorText } from "../components/ui";
import { api } from "../lib/api";

export function Invite({ token, onAccepted }: { token: string; onAccepted: (treeId: string) => void }) {
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ["invite", token], queryFn: () => api.invite(token), retry: false });
  const accept = useMutation({
    mutationFn: () => api.acceptInvite(token),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["trees"] });
      onAccepted(r.treeId);
    },
  });

  // já é membro: entra direto na árvore
  const memberTree = info.data?.alreadyMember ? info.data.treeId : null;
  useEffect(() => {
    if (memberTree) onAccepted(memberTree);
  }, [memberTree, onAccepted]);

  return (
    <div className="min-h-full grid place-items-center p-4">
      <div className="w-full max-w-sm bg-white rounded-3xl border border-line shadow-sm p-6 text-center space-y-4">
        <img src="/favicon.svg" alt="" className="w-12 h-12 mx-auto" />
        {info.data?.alreadyMember ? (
          <p className="text-sm text-muted">A abrir {info.data.treeName}…</p>
        ) : info.data ? (
          <>
            <div>
              <p className="text-sm text-muted">{info.data.inviter ?? "Um familiar"} convidou-o para</p>
              <h1 className="text-xl font-semibold">{info.data.treeName}</h1>
            </div>
            <Button className="w-full" onClick={() => accept.mutate()} disabled={accept.isPending}>
              Juntar-me à árvore
            </Button>
            <ErrorText error={accept.error} />
          </>
        ) : info.error ? (
          <>
            <ErrorText error={info.error} />
            <Button variant="secondary" onClick={() => (window.location.href = "/")}>
              Ir para a minha árvore
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">A abrir convite…</p>
        )}
      </div>
    </div>
  );
}

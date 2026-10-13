import { useState } from "react";
import { useSession } from "./lib/auth";
import { Invite } from "./pages/Invite";
import { Login } from "./pages/Login";
import { TreePage } from "./pages/TreePage";

export function App() {
  const session = useSession();
  const [path, setPath] = useState(window.location.pathname);
  const [acceptedTree, setAcceptedTree] = useState<string>();
  const inviteToken = path.match(/^\/convite\/([\w-]+)/)?.[1];

  if (session.isPending) return <div className="h-full grid place-items-center text-sm text-muted">A carregar…</div>;
  if (!session.data) return <Login subtitle={inviteToken ? "Entre ou crie uma conta para aceitar o convite." : undefined} />;

  if (inviteToken)
    return (
      <Invite
        token={inviteToken}
        onAccepted={(treeId) => {
          window.history.replaceState(null, "", "/");
          setAcceptedTree(treeId);
          setPath("/");
        }}
      />
    );

  return <TreePage initialTreeId={acceptedTree} />;
}

import { useEffect, useState } from "react";
import { useSession } from "./lib/auth";
import { syncPreferences } from "./lib/preferences";
import { rememberInstall } from "./lib/pwa";
import { Invite } from "./pages/Invite";
import { Join, JoinBanner } from "./pages/Join";
import { Login } from "./pages/Login";
import { NewPassword } from "./pages/NewPassword";
import { TreePage } from "./pages/TreePage";

export function App() {
  const session = useSession();
  const [path, setPath] = useState(window.location.pathname);
  const [joinedTree, setJoinedTree] = useState<string>();
  const joinToken = path.match(/^\/familia\/([\w-]+)/)?.[1];
  const inviteToken = path.match(/^\/convite\/([\w-]+)/)?.[1];
  const resetToken = path.match(/^\/nova-senha\/([\w-]+)/)?.[1];
  // preferências da conta (formato, tema…): iguais em todos os dispositivos
  const userId = session.data?.user.id ?? null;
  // a app instalada regista na conta onde está instalada (depois de ler as preferências da conta)
  useEffect(() => void syncPreferences(userId).then(() => userId && rememberInstall()), [userId]);

  const goHome = (treeId?: string) => {
    window.history.replaceState(null, "", "/");
    if (treeId) setJoinedTree(treeId);
    setPath("/");
  };

  if (session.isPending) return <div className="h-full grid place-items-center text-sm text-muted">A carregar…</div>;

  // o link de nova senha funciona com ou sem sessão aberta
  if (resetToken) return <NewPassword token={resetToken} onDone={() => goHome()} />;

  if (!session.data) return <Login banner={joinToken ? <JoinBanner token={joinToken} /> : undefined} />;

  if (joinToken) return <Join token={joinToken} onJoined={(id) => goHome(id || undefined)} />;
  if (inviteToken) return <Invite token={inviteToken} onAccepted={(id) => goHome(id)} />;

  return <TreePage initialTreeId={joinedTree} />;
}

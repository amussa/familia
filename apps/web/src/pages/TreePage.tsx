import { displayIdentifier, type TreeSummary } from "@familia/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff, BellRing, BookHeart, Check, Send, ChevronDown, Copy, Download, History, KeyRound, LogOut, MessageCircle, Pencil, Trash2, Users, Waypoints } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, ErrorText, Field, Input, Logo, Modal, Segmented, cx } from "../components/ui";
import { api, bookUrl, whatsappUrl } from "../lib/api";
import { signOut, useSession } from "../lib/auth";
import { getPreference, setPreference } from "../lib/preferences";
import { HistoryList } from "../components/History";
import { ThemeToggle } from "../components/ThemeToggle";
import { InstallHelp } from "../components/AppTips";
import { disablePush, enablePush, refreshPush, sendTestPush, useInstall, usePush, usePushFailed } from "../lib/pwa";
import { DEFAULT_FORMAT } from "../tree/format";
import { TreeEditor } from "../tree/TreeEditor";

export function TreePage({ initialTreeId }: { initialTreeId?: string }) {
  const qc = useQueryClient();
  // atualiza de vez em quando (ex.: pedidos de senha nova para o dono)
  const trees = useQuery({ queryKey: ["trees"], queryFn: api.trees, refetchInterval: 60_000 });
  // aberta por uma notificação (/?arvore=<id>&actividade): essa árvore, com a atividade à vista
  const [opened] = useState(() => new URLSearchParams(window.location.search));
  const [treeId, setTreeId] = useState<string | null>(initialTreeId ?? opened.get("arvore") ?? getPreference("lastTreeId") ?? null);
  // diálogo aberto a partir do menu da árvore
  const [dialog, setDialog] = useState<"members" | "activity" | "book" | null>(opened.has("actividade") ? "activity" : null);
  // notificações neste dispositivo: estado atual, ligado à conta com sessão iniciada
  useEffect(() => void refreshPush(), []);
  // sem escolha de formato na UI (o horizontal e o FormatToggle ficam no código, se voltarem a ser precisos)
  const format = DEFAULT_FORMAT;
  const [showRename, setShowRename] = useState(false);
  const [kinship, setKinship] = useState(false);

  // garante que há uma árvore escolhida (e cria a primeira automaticamente)
  const createTree = useMutation({
    mutationFn: api.createTree,
    onSuccess: (t) => {
      qc.setQueryData<TreeSummary[]>(["trees"], (old) => [...(old ?? []), t]);
      setTreeId(t.id);
    },
  });
  useEffect(() => {
    if (!trees.data) return;
    if (!trees.data.length) {
      if (!createTree.isPending && !createTree.isSuccess) {
        createTree.mutate("Família");
      }
    } else if (!treeId || !trees.data.some((t) => t.id === treeId)) {
      setTreeId(trees.data[0].id);
    }
  }, [trees.data, treeId, createTree]);

  useEffect(() => {
    if (!treeId) return;
    setPreference("lastTreeId", treeId);
    if (window.location.pathname !== "/" || window.location.search) window.history.replaceState(null, "", "/");
  }, [treeId]);

  const graph = useQuery({
    queryKey: ["tree", treeId],
    queryFn: () => api.tree(treeId!),
    enabled: !!treeId && !!trees.data?.some((t) => t.id === treeId),
    // vários familiares editam ao mesmo tempo: atualiza periodicamente
    refetchInterval: 20_000,
  });

  const current = trees.data?.find((t) => t.id === treeId);
  const rename = useMutation({
    mutationFn: (name: string) => api.renameTree(current!.id, name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["trees"] });
      qc.invalidateQueries({ queryKey: ["tree", current?.id] });
    },
  });

  return (
    <div className="h-full flex flex-col">
      <header className="relative z-30 h-14 shrink-0 flex items-center gap-2 px-3 border-b border-line bg-card/80 backdrop-blur">
        <Logo className="w-7 h-7" />
        <TreeSwitcher
          trees={trees.data ?? []}
          current={current}
          onPick={setTreeId}
          onMembers={() => setDialog("members")}
          onActivity={() => setDialog("activity")}
          onBook={() => setDialog("book")}
          onRename={current?.role === "owner" ? () => setShowRename(true) : undefined}
        />
        <div className="flex-1" />
        {graph.data && graph.data.persons.length > 1 && (
          <button
            onClick={() => setKinship(true)}
            title="Laços: como duas pessoas são família"
            aria-label="Laços de família"
            className="h-9 px-2 sm:px-2.5 shrink-0 flex items-center gap-1.5 rounded-xl text-muted hover:text-ink hover:bg-ink/5 cursor-pointer"
          >
            <Waypoints size={17} />
            <span className="hidden sm:inline text-sm">Laços</span>
          </button>
        )}
        <ThemeToggle />
        <UserMenu />
      </header>

      <main className="flex-1 min-h-0 relative">
        {graph.data ? (
          <TreeEditor key={graph.data.tree.id} graph={graph.data} format={format} kinshipOpen={kinship} onKinship={setKinship} />
        ) : (
          <div className="h-full grid place-items-center text-muted text-sm">
            {graph.error || trees.error ? <ErrorText error={graph.error ?? trees.error} /> : "A carregar a árvore…"}
          </div>
        )}
      </main>

      {dialog === "members" && current && <MembersDialog tree={current} onClose={() => setDialog(null)} />}
      {dialog === "activity" && current && <ActivityDialog treeId={current.id} onClose={() => setDialog(null)} />}
      {dialog === "book" && current && <BookDialog tree={current} onClose={() => setDialog(null)} />}
      {showRename && current && (
        <TreeNameDialog
          title="Mudar nome da árvore"
          submitLabel="Guardar"
          initial={current.name}
          onClose={() => setShowRename(false)}
          onSubmit={(name) => rename.mutateAsync(name).then(() => setShowRename(false))}
        />
      )}
    </div>
  );
}

function TreeSwitcher({
  trees,
  current,
  onPick,
  onMembers,
  onActivity,
  onBook,
  onRename,
}: {
  trees: TreeSummary[];
  current?: TreeSummary;
  onPick: (id: string) => void;
  onMembers: () => void;
  onActivity: () => void;
  onBook: () => void;
  onRename?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const menu = useMenuDismiss(open, setOpen);
  const pending = current?.pendingResets ?? 0;
  return (
    <div ref={menu} className="relative min-w-0">
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative flex items-center gap-1 h-9 px-2 rounded-xl hover:bg-ink/5 font-semibold min-w-0 max-w-full cursor-pointer"
      >
        <span className="truncate">{current?.name ?? "…"}</span>
        <ChevronDown size={16} className="shrink-0 text-muted" />
        {pending > 0 && <PendingBadge count={pending} className="absolute -top-1 -right-2" />}
      </button>
      {open && (
        <div className="absolute z-40 mt-1 w-64 bg-card border border-line rounded-2xl shadow-lg p-1">
          {/* só vale a pena listar quando há mais de uma árvore */}
          {trees.length > 1 && trees.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                onPick(t.id);
                setOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-paper text-sm text-left cursor-pointer"
            >
              <span className="truncate">{t.name}</span>
              {t.id === current?.id && <Check size={15} className="text-brand" />}
            </button>
          ))}
          {trees.length > 1 && <div className="h-px bg-line my-1" />}
          <button
            onClick={() => {
              onMembers();
              setOpen(false);
            }}
            className={menuItem}
          >
            <Users size={15} /> <span className="flex-1 text-left">Membros e convites</span>
            {pending > 0 && <PendingBadge count={pending} />}
          </button>
          <button
            onClick={() => {
              onActivity();
              setOpen(false);
            }}
            className={menuItem}
          >
            <History size={15} /> Actividade
          </button>
          <button
            onClick={() => {
              onBook();
              setOpen(false);
            }}
            className={menuItem}
          >
            <BookHeart size={15} /> Livro da família
          </button>
          {onRename && (
            <button
              onClick={() => {
                onRename();
                setOpen(false);
              }}
              className={menuItem}
            >
              <Pencil size={15} /> Mudar nome
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const menuItem = "w-full flex items-center gap-2 px-3 py-2.5 rounded-xl hover:bg-paper text-sm cursor-pointer";

/**
 * Menus do cabeçalho: fecham ao tocar fora ou com Escape. Sem camada por cima do ecrã, porque o
 * desfoque do cabeçalho prende os elementos `fixed` dentro dele.
 */
function useMenuDismiss(open: boolean, setOpen: (open: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    // na captura: a árvore não consegue impedir que o toque chegue aqui
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);
  return ref;
}

/** Número laranja: pedidos de senha nova por tratar (só o dono vê). */
function PendingBadge({ count, className }: { count: number; className?: string }) {
  return (
    <span
      className={cx("min-w-5 h-5 px-1 rounded-full bg-amber-500 text-white text-[11px] font-semibold grid place-items-center", className)}
      title="Pedidos de senha nova"
    >
      {count}
    </span>
  );
}

/** Avatar da conta: abre um menu com quem tem a sessão iniciada e "Sair". */
function UserMenu() {
  const session = useSession();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const menu = useMenuDismiss(open, setOpen);
  const install = useInstall();
  const push = usePush();
  const pushFailed = usePushFailed();
  const [installHelp, setInstallHelp] = useState(false);
  // notificação de teste: a enviar / resultado
  const [test, setTest] = useState<"sending" | "sent" | "failed" | null>(null);
  const user = session.data?.user;
  const name = (user?.name ?? "").replace(/\s+/g, " ").trim();
  const initial = name.slice(0, 1).toUpperCase();
  return (
    <div ref={menu} className="relative shrink-0">
      <button
        onClick={() => setOpen((o) => !o)}
        title={name}
        aria-label="Conta"
        aria-expanded={open}
        className="h-9 w-9 grid place-items-center rounded-xl hover:bg-ink/5 cursor-pointer"
      >
        <span className="w-7 h-7 rounded-full bg-brand-soft text-brand grid place-items-center text-xs font-semibold">{initial}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 w-64 bg-card border border-line rounded-2xl shadow-lg p-1">
          <div className="flex items-center gap-3 px-3 py-2.5">
            <span className="w-9 h-9 shrink-0 rounded-full bg-brand-soft text-brand grid place-items-center text-sm font-semibold">
              {initial}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium truncate">{name}</span>
              {user && <span className="block text-xs text-muted truncate">{displayIdentifier(user.email)}</span>}
            </span>
          </div>
          <div className="h-px bg-line my-1" />
          {install.canInstall && (
            <button
              onClick={async () => {
                setOpen(false);
                // no iPhone não há botão de instalar: mostra como fazer
                if (!(await install.install())) setInstallHelp(true);
              }}
              className={menuItem}
            >
              <Download size={15} /> Instalar a app
            </button>
          )}
          {push === "on" && (
            <button onClick={() => disablePush()} className={menuItem} title="Tocar para desligar neste dispositivo">
              <BellRing size={15} /> <span className="flex-1 text-left">Notificações ligadas</span>
              <Check size={15} className="text-brand" />
            </button>
          )}
          {push === "on" && (
            <button
              onClick={async () => {
                setTest("sending");
                setTest((await sendTestPush()) ? "sent" : "failed");
                setTimeout(() => setTest(null), 4000);
              }}
              disabled={test === "sending"}
              className={menuItem}
            >
              <Send size={15} />
              {test === "sending" ? "A enviar…" : test === "sent" ? "Enviada: veja as notificações" : test === "failed" ? "Não foi possível enviar" : "Enviar notificação de teste"}
            </button>
          )}
          {push === "off" && (
            <button onClick={() => enablePush()} className={menuItem}>
              <Bell size={15} /> Ativar notificações
            </button>
          )}
          {push === "off" && pushFailed && <p className="px-3 pb-2 text-xs text-danger">Não foi possível ativar neste browser.</p>}
          {push === "needs-install" && (
            <button
              onClick={() => {
                setOpen(false);
                setInstallHelp(true);
              }}
              className={menuItem}
            >
              <Bell size={15} /> <span className="flex-1 text-left">Notificações: instale a app</span>
            </button>
          )}
          {push === "denied" && (
            <div className="flex items-start gap-2 px-3 py-2.5 text-sm text-muted">
              <BellOff size={15} className="mt-0.5 shrink-0" />
              <span>
                {install.standalone
                  ? "Notificações bloqueadas. Ative-as nas definições do telemóvel, nas notificações da app."
                  : "Notificações bloqueadas. Toque no ícone ao lado do endereço (familia.app.co.mz) e permita as notificações."}
              </span>
            </div>
          )}
          <button
            onClick={async () => {
              setOpen(false);
              // este dispositivo deixa de receber as notificações desta conta
              await disablePush();
              await signOut();
              qc.clear();
            }}
            className={menuItem}
          >
            <LogOut size={15} /> Sair
          </button>
        </div>
      )}
      {installHelp && <InstallHelp onClose={() => setInstallHelp(false)} />}
    </div>
  );
}

function TreeNameDialog({
  title,
  submitLabel,
  initial = "",
  onClose,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  initial?: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<unknown>;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSubmit(name.trim()).catch(setError);
        }}
      >
        <Field label="Nome">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="ex.: Família" autoFocus />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" className="w-full">
          {submitLabel}
        </Button>
      </form>
    </Modal>
  );
}

const roleLabel = { owner: "Dono", editor: "Pode editar", viewer: "Só ver" } as const;

function MembersDialog({ tree, onClose }: { tree: TreeSummary; onClose: () => void }) {
  const qc = useQueryClient();
  const session = useSession();
  const isOwner = tree.role === "owner";
  const members = useQuery({ queryKey: ["members", tree.id], queryFn: () => api.members(tree.id) });
  const [resetLink, setResetLink] = useState<{ userId: string; url: string } | null>(null);
  const remove = useMutation({
    mutationFn: (userId: string) => api.removeMember(tree.id, userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members", tree.id] });
      qc.invalidateQueries({ queryKey: ["activity", tree.id] });
    },
  });
  const passwordLink = useMutation({
    mutationFn: (userId: string) => api.passwordLink(tree.id, userId),
    onSuccess: (r, userId) => setResetLink({ userId, url: r.url }),
  });

  return (
    <Modal title="Membros e convites" onClose={onClose}>
      <div className="space-y-5">
        <JoinLinkCard tree={tree} isOwner={isOwner} />

        <section className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted mb-1">Quem já faz parte ({members.data?.length ?? "…"})</h3>
          {members.data?.map((m) => (
            <div key={m.userId} className={cx("rounded-2xl p-2 -mx-2", m.resetRequested && "bg-warn-soft")}>
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 shrink-0 rounded-full bg-brand-soft text-brand grid place-items-center text-sm font-semibold">
                  {m.name.trim().slice(0, 1).toUpperCase()}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium truncate">{m.name.replace(/\s+/g, " ")}</span>
                  <span className="block text-xs text-muted truncate">
                    {m.identifier} · {roleLabel[m.role]}
                  </span>
                </span>
                {isOwner && (
                  <button
                    onClick={() => passwordLink.mutate(m.userId)}
                    className={cx(
                      "shrink-0 flex items-center gap-1 rounded-lg px-2 h-8 text-xs cursor-pointer",
                      m.resetRequested ? "bg-amber-500 text-white font-medium" : "text-muted hover:text-ink hover:bg-ink/5",
                    )}
                    title="Criar um link para escolher uma senha nova"
                  >
                    <KeyRound size={14} /> Repor senha
                  </button>
                )}
                {isOwner && m.userId !== session.data?.user.id && (
                  <button
                    onClick={() => confirm(`Remover ${m.name} da família?`) && remove.mutate(m.userId)}
                    className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger-soft cursor-pointer"
                    aria-label="Remover"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              {m.resetRequested && resetLink?.userId !== m.userId && (
                <p className="text-xs text-warn mt-1 ml-12">Esqueceu a senha e pediu ajuda.</p>
              )}
              {resetLink?.userId === m.userId && (
                <div className="mt-2 ml-12 space-y-2">
                  <p className="text-xs text-muted">Envie este link a {m.name.split(" ")[0]}. Funciona uma vez, durante 7 dias.</p>
                  <ShareButtons
                    url={resetLink.url}
                    message={`Olá ${m.name.split(" ")[0]}! Use este link para escolher uma senha nova na app da nossa família: ${resetLink.url}`}
                  />
                </div>
              )}
            </div>
          ))}
          <ErrorText error={passwordLink.error ?? remove.error} />
        </section>
      </div>
    </Modal>
  );
}

/** Actividade da árvore: as alterações recentes e o agradecimento a quem tem construído a árvore. */
function ActivityDialog({ treeId, onClose }: { treeId: string; onClose: () => void }) {
  const [tab, setTab] = useState<"recent" | "contributors">("recent");
  return (
    <Modal title="Actividade" onClose={onClose}>
      <div className="mb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "recent", label: "Recentes" },
            { value: "contributors", label: "Contribuições" },
          ]}
        />
      </div>
      {tab === "recent" ? <Activity treeId={treeId} /> : <Contributors treeId={treeId} />}
    </Modal>
  );
}

const editionDate = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Maputo" });

/** Livro da família em PDF: a edição mais recente para abrir/imprimir e as anteriores. */
function BookDialog({ tree, onClose }: { tree: TreeSummary; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["book", tree.id],
    queryFn: () => api.book(tree.id),
    // enquanto está a ser preparada, vai vendo se já ficou pronta
    refetchInterval: (query) => (query.state.data?.building ? 4000 : false),
  });
  const build = useMutation({
    mutationFn: () => api.buildBook(tree.id),
    onSuccess: (s) => qc.setQueryData(["book", tree.id], s),
  });
  const [latest, ...older] = q.data?.editions ?? [];
  const isOwner = tree.role === "owner";
  return (
    <Modal title="Livro da família" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          A história da família num PDF para ler e imprimir: todas as pessoas, por gerações, com os factos e detalhes registados, a
          cronologia e os lugares.
        </p>
        {q.error ? (
          <ErrorText error={q.error} />
        ) : !q.data ? (
          <p className="text-sm text-muted">A carregar…</p>
        ) : (
          <>
            {latest ? (
              <div className="rounded-2xl border border-line p-4 space-y-3">
                <div>
                  <p className="font-medium">Edição de {editionDate(latest.createdAt)}</p>
                  <p className="text-xs text-muted">
                    {latest.pages} páginas · {latest.persons} pessoas
                  </p>
                </div>
                <a
                  href={bookUrl(tree.id, latest.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full h-11 sm:h-10 flex items-center justify-center gap-2 rounded-xl bg-brand text-white text-sm font-medium shadow-sm hover:bg-brand/90"
                >
                  <Download size={17} /> Abrir o livro (PDF)
                </a>
              </div>
            ) : (
              !q.data.building && <p className="text-sm">Ainda não há nenhuma edição. A primeira é preparada às 23h30.</p>
            )}
            {q.data.building ? (
              <p className="text-sm text-muted">A preparar uma edição nova… pode demorar alguns minutos.</p>
            ) : (
              <p className="text-xs text-muted">
                {q.data.pendingChanges && latest
                  ? "Há alterações na árvore desde esta edição: entram na próxima, preparada às 23h30."
                  : "Nos dias em que a árvore muda, é preparada uma edição nova às 23h30."}
              </p>
            )}
            {q.data.error && !q.data.building && <p className="text-sm text-danger">{q.data.error}</p>}
            {isOwner && !q.data.building && (
              <Button variant="secondary" className="w-full" onClick={() => build.mutate()} disabled={build.isPending}>
                Preparar uma edição agora
              </Button>
            )}
            <ErrorText error={build.error} />
            {older.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Edições anteriores</summary>
                <ul className="mt-2 space-y-1">
                  {older.map((e) => (
                    <li key={e.id}>
                      <a href={bookUrl(tree.id, e.id)} target="_blank" rel="noreferrer" className="flex justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-paper">
                        <span>{editionDate(e.createdAt)}</span>
                        <span className="text-muted">{e.pages} páginas</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** Link público e permanente para entrar na família. Todos o partilham; só o dono muda o papel ou gera outro. */
function JoinLinkCard({ tree, isOwner }: { tree: TreeSummary; isOwner: boolean }) {
  const qc = useQueryClient();
  const link = useQuery({ queryKey: ["join-link", tree.id], queryFn: () => api.joinLink(tree.id) });
  const update = useMutation({
    mutationFn: (body: { role?: "editor" | "viewer"; regenerate?: boolean }) => api.updateJoinLink(tree.id, body),
    onSuccess: (r) => qc.setQueryData(["join-link", tree.id], r),
  });
  return (
    <section className="rounded-2xl bg-brand-soft p-4 space-y-3">
      <div>
        <h3 className="font-semibold text-brand">Convidar familiares</h3>
        <p className="text-sm text-ink/80">
          Envie este link a quem quiser juntar à família. Quem o abrir entra com o telefone ou email e fica logo na árvore.
        </p>
      </div>
      {link.data ? (
        <>
          <ShareButtons url={link.data.url} message={`Olá! Junta-te à árvore da nossa família «${tree.name}» 🌳 ${link.data.url}`} />
          {isOwner ? (
            <>
              <div>
                <p className="text-xs text-muted mb-1">Quem entra pelo link…</p>
                <Segmented
                  value={link.data.role}
                  onChange={(role) => update.mutate({ role })}
                  options={[
                    { value: "editor", label: "pode editar" },
                    { value: "viewer", label: "só pode ver" },
                  ]}
                />
              </div>
              <button
                onClick={() => confirm("Gerar um link novo? O link atual deixa de funcionar.") && update.mutate({ regenerate: true })}
                className="text-xs text-muted underline underline-offset-2 cursor-pointer"
              >
                Gerar link novo (o atual deixa de funcionar)
              </button>
            </>
          ) : (
            <p className="text-xs text-muted">Quem entra pelo link {link.data.role === "editor" ? "pode editar a árvore" : "só pode ver a árvore"}.</p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">A preparar o link…</p>
      )}
      <ErrorText error={link.error ?? update.error} />
    </section>
  );
}

/** Link + Copiar + WhatsApp */
function ShareButtons({ url, message }: { url: string; message: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <Input readOnly value={url} onFocus={(e) => e.target.select()} className="bg-card text-sm" />
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className={cx("flex-1", copied && "text-brand")}
          onClick={() => {
            navigator.clipboard?.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copiado" : "Copiar"}
        </Button>
        <a
          href={whatsappUrl(message)}
          target="_blank"
          rel="noreferrer"
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl h-11 sm:h-10 text-sm font-medium bg-[#25D366] text-white hover:brightness-95"
        >
          <MessageCircle size={16} /> WhatsApp
        </a>
      </div>
    </div>
  );
}

function Activity({ treeId }: { treeId: string }) {
  const q = useInfiniteQuery({
    queryKey: ["activity", treeId],
    queryFn: ({ pageParam }) => api.activity(treeId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === 50 ? last[last.length - 1].createdAt : undefined),
  });
  if (q.error) return <ErrorText error={q.error} />;
  if (!q.data) return <p className="text-sm text-muted">A carregar…</p>;
  return (
    <div className="space-y-4">
      <HistoryList entries={q.data.pages.flat()} empty="Ainda não há actividade registada" />
      {q.hasNextPage && (
        <Button variant="secondary" className="w-full" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
          {q.isFetchingNextPage ? "A carregar…" : "Ver mais"}
        </Button>
      )}
    </div>
  );
}

/**
 * O que cada membro fez na árvore desde o início (a árvore cresce aos picos: num período curto quase
 * ninguém apareceria). Texto neutro, sem barras nem posições: não expõe quem contribuiu pouco ou nada.
 */
function Contributors({ treeId }: { treeId: string }) {
  // debaixo de ["activity", treeId]: as alterações à árvore também atualizam esta lista
  const q = useQuery({
    queryKey: ["activity", treeId, "contributors"],
    queryFn: () => api.contributors(treeId),
  });
  const added = q.data?.reduce((n, c) => n + c.added, 0) ?? 0;
  return (
    <div className="space-y-4">
      {q.error ? (
        <ErrorText error={q.error} />
      ) : !q.data ? (
        <p className="text-sm text-muted">A carregar…</p>
      ) : !q.data.length ? (
        <p className="text-sm text-muted">Ainda ninguém fez alterações à árvore.</p>
      ) : (
        <>
          {added > 0 && (
            <p className="text-sm">
              {q.data.length} {q.data.length === 1 ? "membro acrescentou" : "membros acrescentaram"}{" "}
              {added === 1 ? "a pessoa" : `as ${added} pessoas`} da árvore.
            </p>
          )}
          <ol className="space-y-3">
            {q.data.map((c) => {
              const parts = [
                c.added && `${c.added} ${c.added === 1 ? "adição" : "adições"}`,
                c.corrected && `${c.corrected} ${c.corrected === 1 ? "correcção" : "correcções"}`,
                c.relations && `${c.relations} ${c.relations === 1 ? "ligação" : "ligações"}`,
                c.photos && `${c.photos} ${c.photos === 1 ? "foto" : "fotos"}`,
                c.facts && `${c.facts} ${c.facts === 1 ? "facto" : "factos"}`,
              ].filter(Boolean);
              return (
                <li key={c.userId ?? c.userName} className="flex gap-3">
                  <span className="mt-0.5 w-7 h-7 shrink-0 rounded-full bg-brand-soft text-brand grid place-items-center text-xs font-semibold">
                    {c.userName.trim().slice(0, 1).toUpperCase()}
                  </span>
                  <div className="flex-1 min-w-0 text-sm">
                    <p className="flex items-baseline gap-2">
                      <span className="flex-1 min-w-0 truncate font-medium">{c.userName.replace(/\s+/g, " ")}</span>
                      <span className="shrink-0 text-xs text-muted">{timeAgo(c.lastAt)}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted">{parts.join(" · ")}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="text-xs text-muted">
            A árvore é feita em conjunto: muitas pessoas foram acrescentadas por um membro e completadas por outros.
          </p>
        </>
      )}
    </div>
  );
}

const relative = new Intl.RelativeTimeFormat("pt-PT", { numeric: "auto" });

/** "há 5 minutos", "ontem", "há 3 semanas" */
function timeAgo(iso: string) {
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of units) if (Math.abs(s) >= size) return relative.format(Math.round(s / size), unit);
  return "agora mesmo";
}

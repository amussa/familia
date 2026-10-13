import type { TreeSummary } from "@familia/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Copy, LogOut, Pencil, Plus, Trash2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, ErrorText, Field, Input, Modal, Segmented, cx } from "../components/ui";
import { api } from "../lib/api";
import { signOut, useSession } from "../lib/auth";
import { HistoryList } from "../components/History";
import { TreeEditor } from "../tree/TreeEditor";

const LAST_TREE = "familia:lastTree";

function readLastTree() {
  try {
    return localStorage.getItem(LAST_TREE);
  } catch {
    return null;
  }
}

export function TreePage({ initialTreeId }: { initialTreeId?: string }) {
  const qc = useQueryClient();
  const trees = useQuery({ queryKey: ["trees"], queryFn: api.trees });
  const [treeId, setTreeId] = useState<string | null>(initialTreeId ?? readLastTree());
  const [showShare, setShowShare] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showRename, setShowRename] = useState(false);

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
    try {
      localStorage.setItem(LAST_TREE, treeId);
    } catch {}
    if (window.location.pathname !== "/") window.history.replaceState(null, "", "/");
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
      <header className="h-14 shrink-0 flex items-center gap-2 px-3 border-b border-line bg-white/80 backdrop-blur">
        <img src="/favicon.svg" alt="" className="w-7 h-7" />
        <TreeSwitcher
          trees={trees.data ?? []}
          current={current}
          onPick={setTreeId}
          onNew={() => setShowNew(true)}
          onRename={current?.role === "owner" ? () => setShowRename(true) : undefined}
        />
        <div className="flex-1" />
        {current && (
          <Button variant="secondary" className="h-9 px-3" onClick={() => setShowShare(true)}>
            <Users size={16} />
            <span className="hidden sm:inline">Família</span>
          </Button>
        )}
        <UserMenu />
      </header>

      <main className="flex-1 min-h-0 relative">
        {graph.data ? (
          <TreeEditor key={graph.data.tree.id} graph={graph.data} />
        ) : (
          <div className="h-full grid place-items-center text-muted text-sm">
            {graph.error || trees.error ? <ErrorText error={graph.error ?? trees.error} /> : "A carregar a árvore…"}
          </div>
        )}
      </main>

      {showShare && current && <ShareDialog tree={current} onClose={() => setShowShare(false)} />}
      {showNew && (
        <TreeNameDialog
          title="Nova árvore"
          submitLabel="Criar"
          onClose={() => setShowNew(false)}
          onSubmit={(name) => createTree.mutateAsync(name).then(() => setShowNew(false))}
        />
      )}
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
  onNew,
  onRename,
}: {
  trees: TreeSummary[];
  current?: TreeSummary;
  onPick: (id: string) => void;
  onNew: () => void;
  onRename?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative min-w-0">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 h-9 px-2 rounded-xl hover:bg-black/5 font-semibold min-w-0 cursor-pointer"
      >
        <span className="truncate">{current?.name ?? "…"}</span>
        <ChevronDown size={16} className="shrink-0 text-muted" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute z-40 mt-1 w-64 bg-white border border-line rounded-2xl shadow-lg p-1">
            {trees.map((t) => (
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
            <div className="h-px bg-line my-1" />
            {onRename && (
              <button
                onClick={() => {
                  onRename();
                  setOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-paper text-sm cursor-pointer"
              >
                <Pencil size={15} /> Mudar nome
              </button>
            )}
            <button
              onClick={() => {
                onNew();
                setOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-paper text-sm text-brand cursor-pointer"
            >
              <Plus size={15} /> Nova árvore
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function UserMenu() {
  const session = useSession();
  const qc = useQueryClient();
  const name = session.data?.user.name ?? "";
  return (
    <button
      title={`Sair (${session.data?.user.email ?? ""})`}
      onClick={async () => {
        await signOut();
        qc.clear();
      }}
      className="flex items-center gap-2 h-9 pl-1 pr-2 rounded-xl hover:bg-black/5 cursor-pointer"
    >
      <span className="w-7 h-7 rounded-full bg-brand-soft text-brand grid place-items-center text-xs font-semibold">
        {name.slice(0, 1).toUpperCase()}
      </span>
      <LogOut size={15} className="text-muted" />
    </button>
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

function ShareDialog({ tree, onClose }: { tree: TreeSummary; onClose: () => void }) {
  const qc = useQueryClient();
  const session = useSession();
  const isOwner = tree.role === "owner";
  const members = useQuery({ queryKey: ["members", tree.id], queryFn: () => api.members(tree.id) });
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [copied, setCopied] = useState(false);
  const invite = useMutation({ mutationFn: () => api.createInvite(tree.id, role) });
  const remove = useMutation({
    mutationFn: (userId: string) => api.removeMember(tree.id, userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members", tree.id] });
      qc.invalidateQueries({ queryKey: ["activity", tree.id] });
    },
  });
  const [tab, setTab] = useState<"members" | "activity">("members");

  return (
    <Modal title={tree.name} onClose={onClose}>
      <div className="mb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "members", label: "Membros" },
            { value: "activity", label: "Atividade" },
          ]}
        />
      </div>
      {tab === "activity" ? (
        <Activity treeId={tree.id} />
      ) : (
      <div className="space-y-5">
        <ul className="space-y-1">
          {members.data?.map((m) => (
            <li key={m.userId} className="flex items-center gap-3 py-1.5">
              <span className="w-8 h-8 rounded-full bg-brand-soft text-brand grid place-items-center text-sm font-semibold">
                {m.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium truncate">{m.name}</span>
                <span className="block text-xs text-muted truncate">{m.email}</span>
              </span>
              <span className="text-xs text-muted">{roleLabel[m.role]}</span>
              {isOwner && m.userId !== session.data?.user.id && (
                <button
                  onClick={() => confirm(`Remover ${m.name}?`) && remove.mutate(m.userId)}
                  className="p-1.5 rounded-lg text-muted hover:text-red-700 hover:bg-red-50 cursor-pointer"
                  aria-label="Remover"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>

        {isOwner && (
          <div className="space-y-3 border-t border-line pt-4">
            <h3 className="text-sm font-semibold">Convidar familiares</h3>
            <p className="text-sm text-muted">Gere uma ligação e envie-a por WhatsApp ou email. É válida durante 14 dias.</p>
            <Segmented
              value={role}
              onChange={(r) => {
                setRole(r);
                invite.reset();
              }}
              options={[
                { value: "editor", label: "Pode editar" },
                { value: "viewer", label: "Só ver" },
              ]}
            />
            {invite.data ? (
              <div className="flex gap-2">
                <Input readOnly value={invite.data.url} onFocus={(e) => e.target.select()} />
                <Button
                  variant="secondary"
                  className={cx("shrink-0", copied && "text-brand")}
                  onClick={() => {
                    navigator.clipboard?.writeText(invite.data!.url);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? <Check size={16} /> : <Copy size={16} />}
                </Button>
              </div>
            ) : (
              <Button className="w-full" onClick={() => invite.mutate()} disabled={invite.isPending}>
                Gerar ligação de convite
              </Button>
            )}
            <ErrorText error={invite.error} />
          </div>
        )}
      </div>
      )}
    </Modal>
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
      <HistoryList entries={q.data.pages.flat()} empty="Ainda não há atividade registada" />
      {q.hasNextPage && (
        <Button variant="secondary" className="w-full" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
          {q.isFetchingNextPage ? "A carregar…" : "Ver mais"}
        </Button>
      )}
    </div>
  );
}

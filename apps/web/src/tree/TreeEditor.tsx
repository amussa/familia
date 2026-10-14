import { fullName, type Relation, type TreeGraph } from "@familia/shared";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import { LocateFixed, Search, Sparkles, UserPlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Modal, cx } from "../components/ui";
import { api } from "../lib/api";
import { LinkDialog, QuickAddDialog, searchPersons, useGraphMutation } from "./dialogs";
import { layoutTree, PERSON_H, PERSON_W, type LayoutMode } from "./layout";
import { nodeTypes, TreeActionsContext, type TreeActions } from "./nodes";
import { PersonForm, toFormValues } from "./PersonForm";
import { PersonPanel } from "./PersonPanel";
import { MobileActionBar } from "./MobileActionBar";
import { edgeTypes } from "./edges";
import { DescribeDialog } from "./DescribeDialog";
import { useIsMobile } from "../lib/useIsMobile";

export function TreeEditor({ graph }: { graph: TreeGraph }) {
  return (
    <ReactFlowProvider>
      <Editor graph={graph} />
    </ReactFlowProvider>
  );
}

function Editor({ graph }: { graph: TreeGraph }) {
  const rf = useReactFlow();
  const canEdit = graph.tree.role !== "viewer";
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addReq, setAddReq] = useState<{ personId: string; relation: Relation } | null>(null);
  const [linkReq, setLinkReq] = useState<{ from: string; to: string } | null>(null);
  const [animate, setAnimate] = useState(false);
  const [showNewPerson, setShowNewPerson] = useState(false);
  const [format, setFormat] = useFormat();
  const [describeFor, setDescribeFor] = useState<string | null>(null);
  const describe = canEdit && graph.aiEnabled ? (id: string) => () => setDescribeFor(id) : () => undefined;
  const isMobile = useIsMobile();
  // telemóvel: a barra de ações aparece primeiro; os detalhes abrem a pedido
  const [details, setDetails] = useState(false);
  const focusNext = useRef<string | "fit" | null>("fit");
  // ao mudar de formato: pessoa de referência e onde estava no ecrã, para a vista não "saltar"
  const keepInView = useRef<{ id: string; sx: number; sy: number } | null>(null);

  const focusPerson = useCallback(
    (id: string, zoom?: number) => {
      const n = rf.getNode(id);
      if (!n) return;
      const z = zoom ?? Math.max(rf.getZoom(), isMobile ? 0.8 : 0.85);
      // sobe o cartão para não ficar tapado pela barra de ações (telemóvel) ou para dar espaço aos botões
      const lift = isMobile ? 130 : 60;
      rf.setCenter(n.position.x + PERSON_W / 2, n.position.y + PERSON_H / 2 + lift / z, { zoom: z, duration: 450 });
    },
    [rf, isMobile],
  );

  // reorganiza a árvore sempre que os dados mudam
  useEffect(() => {
    let cancelled = false;
    layoutTree(graph.persons, graph.unions, FORMATS[format].mode).then((pos) => {
      if (cancelled) return;
      const linked = new Set(graph.unions.flatMap((u) => [u.partnerA, u.partnerB, ...u.children]));
      setNodes([
        // molduras dos casais na vertical (por trás dos cartões)
        ...pos.frames.map<Node>((f) => ({
          id: f.id,
          type: "frame",
          position: { x: f.x, y: f.y },
          data: { w: f.w, h: f.h },
          selectable: false,
          focusable: false,
          draggable: false,
          zIndex: -1,
        })),
        ...graph.persons.map<Node>((p) => ({
          id: p.id,
          type: "person",
          position: pos.persons.get(p.id) ?? { x: 0, y: 0 },
          data: { person: p, isolated: !linked.has(p.id) && graph.persons.length > 1 && p.id !== graph.tree.rootPersonId },
        })),
        ...graph.unions.map<Node>((u) => ({
          id: u.id,
          type: "union",
          position: pos.unions.get(u.id) ?? { x: 0, y: 0 },
          data: {},
          selectable: false,
          focusable: false,
        })),
      ]);
      setEdges(
        graph.unions.flatMap((u) => [
          // casal na vertical: a moldura já mostra o casal, sem linhas cônjuge → ponto;
          // com vários cônjuges, cada casamento é um colchete até ao seu ponto do lado direito
          ...(pos.verticalUnions.has(u.id) ? [] : [u.partnerA, u.partnerB])
            .filter((p): p is string => !!p)
            .map<Edge>((p) => ({
              id: `${p}>${u.id}`,
              source: p,
              sourceHandle: "b",
              target: u.id,
              targetHandle: "t",
              type: pos.sideUnions.has(u.id) ? "partnerSide" : "partner",
              selectable: false,
            })),
          ...u.children.map<Edge>((c) => ({
            id: `${u.id}>${c}`,
            source: u.id,
            sourceHandle: "b",
            target: c,
            targetHandle: "t",
            type: "child",
            data: { busY: pos.busY.get(u.id), stackX: pos.stacked.get(c) },
            selectable: false,
          })),
        ]),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [graph, format]);

  // depois do layout: enquadra a árvore na primeira vez, ou centra a pessoa acabada de criar
  useEffect(() => {
    if (!nodes.length) return;
    const keep = keepInView.current;
    keepInView.current = null;
    if (keep) {
      // mesma pessoa no mesmo sítio do ecrã, com o mesmo zoom
      const n = nodes.find((x) => x.id === keep.id);
      if (n) {
        const { zoom } = rf.getViewport();
        rf.setViewport(
          { x: keep.sx - (n.position.x + PERSON_W / 2) * zoom, y: keep.sy - (n.position.y + PERSON_H / 2) * zoom, zoom },
          { duration: 350 },
        );
      }
      return;
    }
    const target = focusNext.current;
    focusNext.current = null;
    requestAnimationFrame(() => {
      if (target === "fit") {
        const root = graph.tree.rootPersonId;
        if (graph.persons.length > 12 && root) focusPerson(root, 0.9);
        else rf.fitView({ padding: 0.3, maxZoom: 1.1 });
        setTimeout(() => setAnimate(true), 50);
      } else if (target) {
        focusPerson(target);
      }
    });
  }, [nodes, focusPerson, rf, graph]);

  const selected = graph.persons.find((p) => p.id === selectedId) ?? null;
  // linhas da pessoa selecionada (pais, cônjuges, filhos) ficam em destaque e por cima das outras
  const shownEdges = useMemo(() => {
    if (!selectedId) return edges;
    const mine = new Set<string>();
    for (const u of graph.unions) {
      const partners = [u.partnerA, u.partnerB].filter((p): p is string => !!p);
      if (u.children.includes(selectedId)) {
        partners.forEach((p) => mine.add(`${p}>${u.id}`));
        mine.add(`${u.id}>${selectedId}`);
      }
      if (partners.includes(selectedId)) {
        partners.forEach((p) => mine.add(`${p}>${u.id}`));
        u.children.forEach((c) => mine.add(`${u.id}>${c}`));
      }
    }
    return edges.map((e) => (mine.has(e.id) ? { ...e, zIndex: 1, data: { ...e.data, highlight: true } } : e));
  }, [edges, selectedId, graph.unions]);

  const shownNodes = useMemo(() => nodes.map((n) => (n.type === "person" ? { ...n, selected: n.id === selectedId } : n)), [nodes, selectedId]);

  const actions = useMemo<TreeActions>(
    () => ({
      canEdit,
      // com IA, o painel mostra "Descrever a família"; os + à volta do cartão ficam só sem IA
      inlineAdd: canEdit && !isMobile && !graph.aiEnabled,
      rootId: graph.tree.rootPersonId,
      onAdd: (personId, relation) => setAddReq({ personId, relation }),
    }),
    [canEdit, isMobile, graph.aiEnabled, graph.tree.rootPersonId],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const persons = new Set(graph.persons.map((p) => p.id));
      if (c.source !== c.target && persons.has(c.source) && persons.has(c.target)) setLinkReq({ from: c.source, to: c.target });
    },
    [graph.persons],
  );

  const select = (id: string) => {
    setSelectedId(id);
    focusPerson(id);
  };
  const tapNode = (id: string) => {
    setSelectedId(id);
    setDetails(false);
    if (isMobile) focusPerson(id);
  };
  const closeSelection = () => {
    setSelectedId(null);
    setDetails(false);
  };

  return (
    <TreeActionsContext.Provider value={actions}>
      <div className="relative h-full">
        <ReactFlow
          className={cx(animate && "tree-animate")}
          nodes={shownNodes}
          edges={shownEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={false}
          nodesConnectable={canEdit && !isMobile}
          connectionMode={ConnectionMode.Loose}
          connectionRadius={40}
          isValidConnection={(c) => c.source !== c.target && graph.persons.some((p) => p.id === c.target)}
          onConnect={onConnect}
          onNodeClick={(_, n) => n.type === "person" && tapNode(n.id)}
          onPaneClick={closeSelection}
          zoomOnDoubleClick={false}
          minZoom={0.15}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
          deleteKeyCode={null}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#d8d2c4" />
          {!isMobile && <Controls showInteractive={false} position="bottom-left" />}
          {!selected && (
          <MiniMap
            className="!hidden md:!block"
            position="bottom-right"
            pannable
            zoomable
            nodeColor={(n) => (n.type === "union" ? "transparent" : "#c9c2b3")}
            maskColor="rgba(247,245,240,0.7)"
          />
          )}
        </ReactFlow>

        {graph.persons.length > 0 && (
          <div className="absolute top-3 inset-x-3 z-10 flex gap-2 pointer-events-none [&>*]:pointer-events-auto">
            <SearchBox graph={graph} onPick={select} onLocateRoot={() => graph.tree.rootPersonId && focusPerson(graph.tree.rootPersonId, 1)} />
            {canEdit && (
              <Button
                className={cx("ml-auto shrink-0 shadow-md px-3 sm:px-4", selected && details && !isMobile && "md:mr-[388px]")}
                onClick={() => setShowNewPerson(true)}
                title="Adicionar uma pessoa ainda sem ligação"
                aria-label="Adicionar pessoa"
              >
                <UserPlus size={18} />
                <span className="hidden sm:inline">Pessoa</span>
              </Button>
            )}
          </div>
        )}

        {graph.persons.length > 0 && (
          <FormatPicker
            value={format}
            onChange={(f) => {
              if (f === format) return;
              // referência: a pessoa selecionada ou a mais perto do centro do ecrã
              const pane = document.querySelector(".react-flow")?.getBoundingClientRect();
              const { x: vx, y: vy, zoom } = rf.getViewport();
              const center = pane ? { x: (pane.width / 2 - vx) / zoom, y: (pane.height / 2 - vy) / zoom } : { x: 0, y: 0 };
              const people = nodes.filter((n) => n.type === "person");
              const anchor =
                people.find((n) => n.id === selectedId) ??
                people.reduce<Node | undefined>((best, n) => {
                  const d = (m: Node) => Math.hypot(m.position.x + PERSON_W / 2 - center.x, m.position.y + PERSON_H / 2 - center.y);
                  return !best || d(n) < d(best) ? n : best;
                }, undefined);
              if (anchor)
                keepInView.current = {
                  id: anchor.id,
                  sx: (anchor.position.x + PERSON_W / 2) * zoom + vx,
                  sy: (anchor.position.y + PERSON_H / 2) * zoom + vy,
                };
              setFormat(f);
            }}
          />
        )}

        {graph.persons.length > 0 && canEdit && !selected && (
          <div className="absolute bottom-[max(16px,env(safe-area-inset-bottom))] inset-x-4 flex justify-center pointer-events-none">
            <div className="text-xs text-muted bg-white/90 border border-line rounded-full px-4 py-2 shadow-sm text-center">
              {isMobile
                ? "Toque numa pessoa para adicionar familiares"
                : "Clique numa pessoa para adicionar familiares · arraste entre pessoas para as ligar"}
            </div>
          </div>
        )}

        {showNewPerson && (
          <NewPersonDialog
            graph={graph}
            onClose={() => setShowNewPerson(false)}
            onCreated={(id) => {
              focusNext.current = id;
              setSelectedId(id);
            }}
          />
        )}

        {graph.persons.length === 0 && <EmptyState graph={graph} onCreated={(id) => (focusNext.current = id)} />}

        {/* primeiro o resumo compacto; o painel completo só abre em "Ver detalhes" */}
        {selected && !details && (
          <MobileActionBar
            person={selected}
            canEdit={canEdit}
            onAdd={(relation) => setAddReq({ personId: selected.id, relation })}
            onDetails={() => setDetails(true)}
            onClose={closeSelection}
            onDescribe={describe(selected.id)}
          />
        )}

        {selected && details && (
          <PersonPanel
            key={selected.id}
            graph={graph}
            person={selected}
            onClose={() => setDetails(false)}
            onSelect={select}
            onAdd={(relation) => setAddReq({ personId: selected.id, relation })}
            onDescribe={describe(selected.id)}
          />
        )}

        {describeFor && graph.persons.some((p) => p.id === describeFor) && (
          <DescribeDialog
            graph={graph}
            person={graph.persons.find((p) => p.id === describeFor)!}
            onClose={() => setDescribeFor(null)}
            onDone={(ids) => {
              // mostra a família nova: enquadra a pessoa descrita e as novas, sem painel a tapar
              setSelectedId(null);
              setDetails(false);
              requestAnimationFrame(() => rf.fitView({ nodes: ids.map((id) => ({ id })), padding: 0.25, maxZoom: 1, duration: 500 }));
            }}
          />
        )}

        {addReq && (
          <QuickAddDialog
            graph={graph}
            {...addReq}
            onClose={() => setAddReq(null)}
            onCreated={(id) => {
              focusNext.current = id;
              setSelectedId(id);
            }}
          />
        )}
        {linkReq && <LinkDialog graph={graph} fromId={linkReq.from} toId={linkReq.to} onClose={() => setLinkReq(null)} />}
      </div>
    </TreeActionsContext.Provider>
  );
}

function SearchBox({ graph, onPick, onLocateRoot }: { graph: TreeGraph; onPick: (id: string) => void; onLocateRoot: () => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const results = q ? searchPersons(graph.persons, q).slice(0, 8) : [];
  return (
    <div className="flex gap-2 flex-1 min-w-0 max-w-[340px]">
      <div className="relative flex-1">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) {
              onPick(results[0].id);
              setOpen(false);
            }
          }}
          placeholder="Procurar…"
          className="pl-9 shadow-sm"
        />
        {open && results.length > 0 && (
          <ul className="absolute mt-1 w-full bg-white border border-line rounded-xl shadow-lg py-1 max-h-80 overflow-y-auto">
            {results.map((p) => (
              <li key={p.id}>
                <button
                  className="w-full text-left px-3 py-3 sm:py-2 text-sm hover:bg-paper cursor-pointer"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onPick(p.id);
                    setOpen(false);
                  }}
                >
                  {fullName(p)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {graph.tree.rootPersonId && (
        <button
          onClick={onLocateRoot}
          title="Centrar na pessoa principal"
          aria-label="Centrar na pessoa principal"
          className="h-11 w-11 sm:h-10 sm:w-10 shrink-0 grid place-items-center rounded-xl bg-white border border-line shadow-sm hover:bg-paper cursor-pointer"
        >
          <LocateFixed size={17} />
        </button>
      )}
    </div>
  );
}

function EmptyState({ graph, onCreated }: { graph: TreeGraph; onCreated: (id: string) => void }) {
  const m = useGraphMutation(graph.tree.id, (v: Parameters<typeof api.createPerson>[1]) => api.createPerson(graph.tree.id, v));
  if (graph.tree.role === "viewer") {
    return <div className="absolute inset-0 grid place-items-center text-muted">Esta árvore ainda está vazia.</div>;
  }
  return (
    <div className="absolute inset-0 grid place-items-center p-4">
      <div className="w-full max-w-sm bg-white rounded-3xl border border-line shadow-xl p-6">
        <div className="w-12 h-12 rounded-2xl bg-brand-soft text-brand grid place-items-center mb-4">
          <Sparkles size={22} />
        </div>
        <h2 className="text-lg font-semibold">Comece por si</h2>
        <p className="text-sm text-muted mb-5">Adicione-se à árvore. Depois é só tocar no seu cartão para juntar pais, filhos, irmãos e cônjuge.</p>
        <PersonForm compact initial={toFormValues()} submitLabel="Criar a minha árvore" pending={m.isPending} onSubmit={(v) => m.mutateAsync(v).then((r) => onCreated(r.personId))} />
      </div>
    </div>
  );
}

/** Pessoa ainda sem parentesco: fica à parte até alguém a ligar. */
function NewPersonDialog({ graph, onClose, onCreated }: { graph: TreeGraph; onClose: () => void; onCreated: (id: string) => void }) {
  const m = useGraphMutation(graph.tree.id, (v: Parameters<typeof api.createPerson>[1]) => api.createPerson(graph.tree.id, v));
  return (
    <Modal title="Nova pessoa" onClose={onClose}>
      <p className="text-sm text-muted mb-4">
        Fica na árvore sem ligação. Mais tarde, arraste-a até um familiar ou use os botões + para indicar o parentesco.
      </p>
      <PersonForm
        initial={toFormValues()}
        submitLabel="Adicionar"
        pending={m.isPending}
        onSubmit={(v) =>
          m.mutateAsync(v).then((r) => {
            onCreated(r.personId);
            onClose();
          })
        }
      />
    </Modal>
  );
}

// ---------- Ensaio de formatos de visualização ----------

const FORMATS = {
  // cada geração numa linha, casais e irmãos lado a lado
  horizontal: { label: "Horizontal", mode: { couplesVertical: false, leavesVertical: false } },
  // casais e irmãos sem descendência empilhados: árvore mais estreita
  vertical: { label: "Vertical", mode: { couplesVertical: true, leavesVertical: true } },
} satisfies Record<string, { label: string; mode: LayoutMode }>;
type Format = keyof typeof FORMATS;

/** Formato escolhido, lembrado neste browser. */
function useFormat() {
  const [format, setFormat] = useState<Format>(() => {
    try {
      const v = localStorage.getItem("familia:formato");
      return v && v in FORMATS ? (v as Format) : "horizontal";
    } catch {
      return "horizontal";
    }
  });
  const set = (f: Format) => {
    setFormat(f);
    try {
      localStorage.setItem("familia:formato", f);
    } catch {}
  };
  return [format, set] as const;
}

function FormatPicker({ value, onChange }: { value: Format; onChange: (f: Format) => void }) {
  return (
    <div className="absolute top-[68px] left-3 z-10 flex items-center gap-1 rounded-xl border border-line bg-white/95 p-1 shadow-sm text-xs">
      <span className="px-2 text-muted">Formato</span>
      {(Object.keys(FORMATS) as Format[]).map((f) => (
        <button
          key={f}
          onClick={() => onChange(f)}
          className={cx("h-7 px-2.5 rounded-lg cursor-pointer", f === value ? "bg-brand text-white font-medium" : "text-ink hover:bg-paper")}
        >
          {FORMATS[f].label}
        </button>
      ))}
    </div>
  );
}

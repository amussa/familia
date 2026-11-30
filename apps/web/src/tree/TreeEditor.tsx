import { fullName, nameWithNickname, type Gender, type Relation, type TreeGraph } from "@familia/shared";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import { LoaderCircle, LocateFixed, Network, Search, Sparkles, UserPlus, Waypoints, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Button, Input, Modal, cx } from "../components/ui";
import { api } from "../lib/api";
import { personForAccount, QuickAddDialog, searchPersons, useGraphMutation, type AddPickState } from "./dialogs";
import { useTheme } from "../lib/theme";
import { FORMATS, type Format } from "./format";
import { layoutTree, PERSON_H, PERSON_W, type LayoutResult, type MissingParent } from "./layout";
import { layoutInWorker } from "./layoutInWorker";
import { nodeTypes, TreeActionsContext, type TreeActions } from "./nodes";
import { PersonForm, toFormValues } from "./PersonForm";
import { PersonPanel } from "./PersonPanel";
import { MobileActionBar } from "./MobileActionBar";
import { anchor, edgePath, pathBounds, type FamilyEdgeData, type Line } from "./edges";
import { describeRelation, MissingBar, missingEdges, RelationBar, type RelationPick } from "./RelationBar";
import { DescribeDialog } from "./DescribeDialog";
import { KinshipDialog, type KinshipPick } from "./KinshipDialog";
import { DatesDialog } from "./DatesDialog";
import { kinship, pathHighlight } from "../lib/kinship";
import { useIsMobile } from "../lib/useIsMobile";
import { setPreference, usePreference } from "../lib/preferences";
import { useSession } from "../lib/auth";
import { AppTip, useAppTip } from "../components/AppTips";

interface EditorProps {
  graph: TreeGraph;
  format: Format;
  /** diálogo Laços aberto (o botão está no cabeçalho) */
  kinshipOpen: boolean;
  onKinship: (open: boolean) => void;
  /** diálogo Datas aberto (a partir do menu da família) */
  datesOpen: boolean;
  onDates: (open: boolean) => void;
}

/** Espera que o browser pinte o que já está pedido (o aviso de "a desenhar"). */
const afterPaint = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

export function TreeEditor(props: EditorProps) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

function Editor({ graph, format, kinshipOpen, onKinship, datesOpen, onDates }: EditorProps) {
  const rf = useReactFlow();
  const theme = useTheme();
  const canEdit = graph.tree.role !== "viewer";
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // relação escolhida tocando numa linha (ou no ponto do casal); exclusiva com a pessoa selecionada
  const [relPick, setRelPick] = useState<RelationPick | null>(null);
  // pais em falta ("?") do último desenho e o escolhido (exclusivo com a pessoa e com a relação)
  const [missing, setMissing] = useState<MissingParent[]>([]);
  const [missingPick, setMissingPick] = useState<string | null>(null);
  type AddReq = { personId: string; relation: Relation; gender?: Gender; missingIn?: string[]; restore?: AddPickState & { pickedId?: string } };
  const [addReq, setAddReq] = useState<AddReq | null>(null);
  // a escolher na árvore a pessoa para o diálogo de adicionar (fecha e volta depois, como nos Laços)
  const [addPicking, setAddPicking] = useState<{ req: AddReq; state: AddPickState; exclude: string[] } | null>(null);
  const [animate, setAnimate] = useState(false);
  const [showNewPerson, setShowNewPerson] = useState(false);
  const [describeFor, setDescribeFor] = useState<string | null>(null);
  const describe = canEdit && graph.aiEnabled ? (id: string) => () => setDescribeFor(id) : () => undefined;
  const isMobile = useIsMobile();
  // por baixo da árvore: sugerir instalar a app (telemóvel) ou ativar as notificações
  const { tip, dismiss: dismissTip } = useAppTip(isMobile);
  // primeiro o resumo compacto; os detalhes abrem a pedido, ou logo se o painel estiver fixado (desktop)
  const [details, setDetails] = useState(false);
  const pinned = usePreference("panelPinned") ?? false;
  const pin = (on: boolean) => setPreference("panelPinned", on);
  const focusNext = useRef<string | "fit" | null>("fit");
  // ao mudar de formato: pessoa de referência e onde estava no ecrã, para a vista não "saltar"
  const keepInView = useRef<{ id: string; sx: number; sy: number } | null>(null);
  const prevFormat = useRef(format);
  // a calcular o desenho da árvore (segundos em árvores grandes, por exemplo ao mudar de formato);
  // o aviso só aparece quando o último desenho demorou (ou, da primeira vez, numa árvore grande)
  const [busy, setBusy] = useState(false);
  const layoutMs = useRef<number | null>(null);
  // enquanto o mapa se mexe, o browser desloca a imagem já desenhada em vez de redesenhar os cartões
  // (só durante o movimento: com isto sempre ligado o texto ficava desfocado depois de um zoom)
  const flowWrap = useRef<HTMLDivElement>(null);
  // Laços: as duas pessoas escolhidas (ficam para a próxima vez) e o caminho mostrado na árvore
  const [kin, setKin] = useState<KinshipPick>({ a: null, b: null, blood: false });
  const [kinShown, setKinShown] = useState(false);
  // reaberto pela faixa do caminho: as mesmas duas pessoas
  const [kinReopen, setKinReopen] = useState<KinshipPick | null>(null);
  // a escolher uma das duas pessoas tocando-lhe na árvore (o diálogo fica fechado até lá)
  const [kinPicking, setKinPicking] = useState<{ slot: "a" | "b"; pick: KinshipPick } | null>(null);
  // reaberto pelo botão do cabeçalho a meio da escolha: deixa de escolher
  useEffect(() => {
    if (kinshipOpen) setKinPicking(null);
  }, [kinshipOpen]);
  // quem tem a sessão iniciada, se o nome da conta apontar para uma só pessoa da árvore
  const accountName = useSession().data?.user.name;
  const me = useMemo(() => personForAccount(graph.persons, accountName), [graph.persons, accountName]);
  const path = useMemo(
    () => (kinShown && !kinPicking && kin.a && kin.b ? kinship(graph, kin.a, kin.b, kin.blood) : null),
    [kinShown, kinPicking, kin, graph],
  );
  const highlight = useMemo(() => path && pathHighlight(graph, path), [path, graph]);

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
    // mudou o formato: guarda a pessoa de referência (a selecionada ou a mais perto do centro do ecrã)
    // e onde está no ecrã, antes de os cartões mudarem de sítio
    if (prevFormat.current !== format && nodes.length) {
      const pane = document.querySelector(".react-flow")?.getBoundingClientRect();
      const { x: vx, y: vy, zoom } = rf.getViewport();
      const center = pane ? { x: (pane.width / 2 - vx) / zoom, y: (pane.height / 2 - vy) / zoom } : { x: 0, y: 0 };
      const people = nodes.filter((n) => n.type === "person");
      const d = (m: Node) => Math.hypot(m.position.x + PERSON_W / 2 - center.x, m.position.y + PERSON_H / 2 - center.y);
      const anchor = people.find((n) => n.id === selectedId) ?? people.reduce<Node | undefined>((b, n) => (!b || d(n) < d(b) ? n : b), undefined);
      if (anchor)
        keepInView.current = { id: anchor.id, sx: (anchor.position.x + PERSON_W / 2) * zoom + vx, sy: (anchor.position.y + PERSON_H / 2) * zoom + vy };
    }
    prevFormat.current = format;
    // desenho que demora: num worker, com o aviso no ecrã e a página a responder;
    // numa árvore pequena é instantâneo e calcula-se aqui
    const slow = layoutMs.current === null ? graph.persons.length > 80 : layoutMs.current > 250;
    if (slow) setBusy(true);
    const abort = new AbortController();
    // se o browser não correr o worker, o cálculo ocupa a página: primeiro deixa-o mostrar o aviso
    (slow ? afterPaint() : Promise.resolve()).then(async () => {
      if (cancelled) return;
      const started = performance.now();
      const req = { persons: graph.persons, unions: graph.unions, mode: FORMATS[format].mode };
      let pos: LayoutResult;
      try {
        pos = slow ? await layoutInWorker(req, abort.signal) : await layoutTree(req.persons, req.unions, req.mode);
      } catch (e) {
        if (cancelled) return; // cancelado: já foi pedido um desenho mais recente
        throw e;
      }
      layoutMs.current = performance.now() - started;
      if (cancelled) return;
      const linked = new Set(graph.unions.flatMap((u) => [u.partnerA, u.partnerB, ...u.children]));
      setMissing(pos.missing);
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
        // pai ou mãe em falta: um "?" no lugar de quem falta
        ...pos.missing.map<Node>((m) => ({
          id: m.id,
          type: "missing",
          position: pos.persons.get(m.id)!,
          data: { gender: m.gender },
          selectable: false,
          focusable: false,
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
        ]).concat(
          // "?" → ponto do casal (na vertical, a moldura já mostra o casal)
          pos.missing.flatMap((m) =>
            m.unionIds
              .filter((id) => !pos.verticalUnions.has(id))
              .map<Edge>((id) => ({
                id: `${m.id}>${id}`,
                source: m.id,
                sourceHandle: "b",
                target: id,
                targetHandle: "t",
                type: pos.sideUnions.has(id) ? "partnerSide" : "partner",
                selectable: false,
              })),
          ),
        ),
      );
      setBusy(false);
    });
    return () => {
      cancelled = true;
      abort.abort();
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
  const relation = useMemo(() => relPick && describeRelation(graph, relPick), [graph, relPick]);
  // o "?" escolhido, se ainda existir (desaparece quando se indica quem falta)
  const picked = missing.find((m) => m.id === missingPick) ?? null;
  // linhas da pessoa selecionada (pais, cônjuges, filhos) ficam em destaque e por cima das outras
  const shownEdges = useMemo(() => {
    if (highlight) {
      // caminho dos Laços: em destaque, o resto esbatido
      const on = highlight.edges;
      return edges.map((e) => ({ ...e, zIndex: on.has(e.id) ? 1 : 0, data: { ...e.data, highlight: on.has(e.id), dim: !on.has(e.id) } }));
    }
    if (relation) return edges.map((e) => (relation.edges.has(e.id) ? { ...e, zIndex: 1, data: { ...e.data, highlight: true } } : e));
    if (picked) {
      // "?" escolhido: o casal com o "?" e os filhos
      const on = missingEdges(graph, picked);
      return edges.map((e) => (on.has(e.id) ? { ...e, zIndex: 1, data: { ...e.data, highlight: true } } : e));
    }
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
  }, [edges, selectedId, graph, highlight, relation, picked]);

  // caminho de cada linha (só muda quando a árvore se reorganiza)
  const linePaths = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const out = new Map<string, { d: string; b: ReturnType<typeof pathBounds> }>();
    for (const e of edges) {
      const s = byId.get(e.source);
      const t = byId.get(e.target);
      if (!s || !t) continue;
      const d = edgePath(e.type, anchor(s, "bottom"), anchor(t, "top"), e.data as FamilyEdgeData | undefined);
      out.set(e.id, { d, b: pathBounds(d) });
    }
    return out;
  }, [nodes, edges]);
  // as linhas todas num só desenho (ver LinesNode): as normais por trás dos cartões, as destacadas por cima
  const lineNodes = useMemo(() => {
    const groups: { id: string; zIndex: number; lines: Line[] }[] = [
      { id: "__lines", zIndex: -1, lines: [] },
      { id: "__lines-hi", zIndex: 1, lines: [] },
    ];
    for (const e of shownEdges) {
      const p = linePaths.get(e.id);
      if (!p) continue;
      const data = e.data as FamilyEdgeData | undefined;
      groups[data?.highlight ? 1 : 0].lines.push({ id: e.id, d: p.d, highlight: data?.highlight, dim: data?.dim });
    }
    // margem à volta das linhas: metade da faixa do toque, e um pouco mais
    const pad = 14;
    return groups
      .filter((g) => g.lines.length)
      .map<Node>((g) => {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const l of g.lines) {
          const { b } = linePaths.get(l.id)!;
          minX = Math.min(minX, b.minX);
          minY = Math.min(minY, b.minY);
          maxX = Math.max(maxX, b.maxX);
          maxY = Math.max(maxY, b.maxY);
        }
        minX -= pad;
        minY -= pad;
        return {
          id: g.id,
          type: "lines",
          position: { x: minX, y: minY },
          data: { lines: g.lines, ox: minX, oy: minY, w: maxX + pad - minX, h: maxY + pad - minY },
          zIndex: g.zIndex,
          selectable: false,
          focusable: false,
          draggable: false,
          // só as linhas apanham toques; o resto do nó (do tamanho da árvore) deixa-os passar para o mapa
          style: { pointerEvents: "none" },
        };
      });
  }, [shownEdges, linePaths]);

  const shownNodes = useMemo(
    () =>
      nodes.map((n) => {
        const m =
          n.type === "person" ? { ...n, selected: n.id === selectedId } : n.type === "missing" ? { ...n, selected: n.id === missingPick } : n;
        const off =
          highlight &&
          (n.type === "person" ? !highlight.persons.has(n.id) : n.type === "union" ? !highlight.unions.has(n.id) : n.type === "missing");
        return off ? { ...m, style: { opacity: 0.3 } } : m;
      }).concat(lineNodes),
    [nodes, selectedId, missingPick, highlight, lineNodes],
  );

  const actions = useMemo<TreeActions>(
    () => ({
      // com IA, o painel mostra "Descrever a família"; os + à volta do cartão ficam só sem IA
      inlineAdd: canEdit && !isMobile && !graph.aiEnabled,
      rootId: graph.tree.rootPersonId,
      onAdd: (personId, relation) => setAddReq({ personId, relation }),
    }),
    [canEdit, isMobile, graph.aiEnabled, graph.tree.rootPersonId],
  );

  const select = (id: string) => {
    setRelPick(null);
    setMissingPick(null);
    setSelectedId(id);
    focusPerson(id);
  };
  // de volta ao diálogo dos Laços, com a pessoa escolhida na árvore (ou sem mudanças, ao cancelar)
  const endKinPicking = (v: KinshipPick) => {
    setKin(v);
    setKinReopen(v);
    setKinPicking(null);
    onKinship(true);
  };
  const tapNode = (id: string) => {
    if (addPicking) {
      if (addPicking.exclude.includes(id)) return;
      setAddReq({ ...addPicking.req, restore: { ...addPicking.state, pickedId: id } });
      setAddPicking(null);
      return;
    }
    if (kinPicking) {
      const { slot, pick } = kinPicking;
      // a mesma pessoa não pode estar dos dois lados
      if (id !== (slot === "a" ? pick.b : pick.a)) endKinPicking({ ...pick, [slot]: id, blood: false });
      return;
    }
    setRelPick(null);
    setMissingPick(null);
    setSelectedId(id);
    setDetails(pinned && !isMobile);
    if (isMobile) focusPerson(id);
  };
  // "?" de um pai ou mãe em falta: mostra a relação (o casal e os filhos) e o painel com o link para
  // indicar quem é; o formulário só abre a pedido
  const tapMissing = (id: string) => {
    if (kinPicking || addPicking) return;
    setSelectedId(null);
    setDetails(false);
    setRelPick(null);
    setMissingPick(id);
    if (isMobile) focusPerson(id);
  };
  const tapRelation = (pick: RelationPick) => {
    if (kinPicking || addPicking) return;
    setSelectedId(null);
    setDetails(false);
    setMissingPick(null);
    setRelPick(pick);
  };
  // linha de um filho: só o último troço (até ao cartão) é dele; a descida do ponto, a faixa do casal e a
  // linha vertical dos filhos em coluna são partilhadas pelos irmãos e mostram a família toda. As linhas
  // sobrepõem-se nos troços partilhados, por isso o filho decide-se pelo sítio do toque, não pela linha tocada.
  const edgePick = (ev: MouseEvent, e: Edge): RelationPick => {
    if (e.type !== "child") return { unionId: e.target };
    const at = rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
    const near = 14;
    const own = edges.find((c) => {
      if (c.type !== "child" || c.source !== e.source) return false;
      const n = rf.getNode(c.target);
      if (!n) return false;
      const { busY, stackX } = (c.data ?? {}) as FamilyEdgeData;
      // em coluna: o troço horizontal que entra no cartão pela esquerda
      if (stackX !== undefined) return Math.abs(at.y - (n.position.y + PERSON_H / 2)) < near && at.x > stackX + 4 && at.x < n.position.x + 4;
      // por baixo da faixa do casal: a descida até ao cartão
      return Math.abs(at.x - (n.position.x + PERSON_W / 2)) < near && at.y > (busY ?? n.position.y - 16) + 4 && at.y < n.position.y + 4;
    });
    return own ? { unionId: e.source, childId: own.target } : { unionId: e.source };
  };
  const closeSelection = () => {
    setSelectedId(null);
    setDetails(false);
    setRelPick(null);
    setMissingPick(null);
  };
  // ao abrir os Laços: à esquerda quem tem a sessão iniciada e à direita a pessoa selecionada (ou a da
  // última vez); sem saber quem é, a selecionada (ou a da última vez, ou a principal) à esquerda
  const kinDefaults = (): KinshipPick => {
    const a = me ?? selectedId ?? kin.a ?? graph.tree.rootPersonId;
    const b = [me && selectedId, kin.b, kin.a].find((id) => id && id !== a) ?? null;
    return { a, b, blood: kin.blood && a === kin.a && b === kin.b };
  };

  return (
    <TreeActionsContext.Provider value={actions}>
      <div ref={flowWrap} className="relative h-full">
        <ReactFlow
          colorMode={theme}
          className={cx(animate && "tree-animate", (kinPicking || addPicking) && "tree-picking")}
          nodes={shownNodes}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          // árvores grandes (centenas de pessoas): só os cartões à vista ficam na página, para o arrasto com o
          // dedo não ter de redesenhar a árvore toda no telemóvel; as linhas são um só desenho (ver LinesNode)
          onlyRenderVisibleElements
          onMoveStart={() => flowWrap.current?.classList.add("tree-moving")}
          onMoveEnd={() => flowWrap.current?.classList.remove("tree-moving")}
          onNodeClick={(ev, n) => {
            if (n.type === "lines") {
              // toque numa linha (o nó das linhas só apanha toques nas linhas)
              const id = (ev.target as Element).closest("[data-edge-id]")?.getAttribute("data-edge-id");
              const e = id ? edges.find((x) => x.id === id) : undefined;
              // ponto do casal e linhas partilhadas: o casal e os filhos; último troço até um filho: ele e os pais
              if (e) tapRelation(edgePick(ev, e));
            } else if (n.type === "person") tapNode(n.id);
            else if (n.type === "union") tapRelation({ unionId: n.id });
            else if (n.type === "missing") tapMissing(n.id);
          }}
          onPaneClick={() => !kinPicking && !addPicking && closeSelection()}
          zoomOnDoubleClick={false}
          // no computador o scroll (dois dedos no trackpad, roda do rato, Shift+roda) desloca o mapa;
          // o zoom fica no gesto de pinça, em Ctrl/⌘+roda e nos botões
          panOnScroll
          minZoom={0.15}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
          deleteKeyCode={null}
        >
          {/* no telemóvel fundo liso: os pontos são redesenhados a cada movimento do dedo */}
          {!isMobile && <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="var(--color-dots)" />}
          {!isMobile && <Controls showInteractive={false} position="bottom-left" />}
          {/* no telemóvel não existe (escondido só com CSS continuava a ser recalculado a cada movimento) */}
          {!isMobile && !selected && !relation && !picked && (
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            nodeColor={(n) => (n.type === "union" ? "transparent" : "var(--color-edge)")}
            nodeClassName={(n) => (n.type === "lines" ? "hidden" : "")}
            maskColor="color-mix(in srgb, var(--color-paper) 70%, transparent)"
          />
          )}
        </ReactFlow>

        {graph.persons.length > 0 && (
          <div className="absolute top-3 inset-x-3 z-10 flex gap-2 pointer-events-none [&>*]:pointer-events-auto">
            <SearchBox graph={graph} onPick={kinPicking || addPicking ? (id) => focusPerson(id) : select} onLocateRoot={() => graph.tree.rootPersonId && focusPerson(graph.tree.rootPersonId, 1)} />
            {canEdit && !kinPicking && !addPicking && (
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


        {busy && (
          <div className="absolute inset-0 z-20 grid place-items-center pointer-events-none">
            <div role="status" className="flex items-center gap-2 rounded-full bg-card border border-line shadow-lg px-4 py-2.5 text-sm">
              <LoaderCircle size={18} className="animate-spin text-brand" />A desenhar a árvore…
            </div>
          </div>
        )}

        {graph.persons.length > 0 && tip && !selected && !relation && !picked && !path && !kinPicking && !addPicking && <AppTip tip={tip} onDismiss={dismissTip} />}

        {graph.persons.length > 0 && canEdit && !selected && !relation && !picked && !path && !tip && !kinPicking && !addPicking && (
          <div className="absolute bottom-[max(16px,env(safe-area-inset-bottom))] inset-x-4 flex justify-center pointer-events-none">
            <div className="text-xs text-muted bg-card/90 border border-line rounded-full px-4 py-2 shadow-sm text-center">
              {isMobile ? "Toque" : "Clique"} numa pessoa para adicionar familiares
            </div>
          </div>
        )}

        {path && !selected && !relation && !picked && (
          <div className="absolute bottom-[max(16px,env(safe-area-inset-bottom))] inset-x-3 z-10 flex justify-center pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-2 max-w-full bg-card border border-brand/40 rounded-full shadow-lg pl-4 pr-1 py-1 text-sm">
              <Waypoints size={16} className="text-brand shrink-0" />
              <span className="truncate">
                <b>{fullName(graph.persons.find((p) => p.id === path.b)!)}</b> é {path.bToA} de{" "}
                <b>{fullName(graph.persons.find((p) => p.id === path.a)!)}</b>
              </span>
              <button
                onClick={() => {
                  setKinReopen(kin);
                  onKinship(true);
                }}
                className="shrink-0 h-8 px-3 rounded-full text-brand font-medium hover:bg-brand-soft cursor-pointer"
              >
                Ver
              </button>
              <button
                onClick={() => setKinShown(false)}
                className="shrink-0 h-8 w-8 grid place-items-center rounded-full text-muted hover:text-ink hover:bg-ink/5 cursor-pointer"
                aria-label="Deixar de mostrar o caminho"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {(kinPicking || addPicking) && (
          <div className="absolute bottom-[max(16px,env(safe-area-inset-bottom))] inset-x-3 z-10 flex justify-center pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-2 max-w-full bg-card border border-brand/40 rounded-full shadow-lg pl-4 pr-1 py-1 text-sm">
              <Network size={16} className="text-brand shrink-0" />
              <span className="truncate">{isMobile ? "Toque" : "Clique"} numa pessoa na árvore</span>
              <button
                onClick={() => {
                  if (kinPicking) return endKinPicking(kinPicking.pick);
                  // de volta ao diálogo, como estava
                  setAddReq({ ...addPicking!.req, restore: addPicking!.state });
                  setAddPicking(null);
                }}
                className="shrink-0 h-8 px-3 rounded-full text-muted font-medium hover:text-ink hover:bg-ink/5 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {kinshipOpen && (
          <KinshipDialog
            graph={graph}
            initial={kinReopen ?? kinDefaults()}
            onChange={setKin}
            onClose={() => {
              setKinReopen(null);
              onKinship(false);
            }}
            onPickInTree={(slot, v) => {
              setKinPicking({ slot, pick: v });
              closeSelection();
              onKinship(false);
            }}
            onShow={(v) => {
              setKin(v);
              setKinShown(true);
              setKinReopen(null);
              closeSelection();
              onKinship(false);
              const k = v.a && v.b ? kinship(graph, v.a, v.b, v.blood) : null;
              if (k)
                requestAnimationFrame(() =>
                  rf.fitView({ nodes: [...pathHighlight(graph, k).persons].map((id) => ({ id })), padding: 0.3, maxZoom: 1, duration: 500 }),
                );
            }}
          />
        )}

        {datesOpen && (
          <DatesDialog
            graph={graph}
            onClose={() => onDates(false)}
            onPick={(id) => {
              onDates(false);
              select(id);
            }}
          />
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

        {/* primeiro o resumo compacto; o painel completo abre em "Ver detalhes" ou logo, se estiver fixado */}
        {relation && relPick && !selected && (
          <RelationBar graph={graph} pick={relPick} canEdit={canEdit} onSelect={tapNode} onPick={setRelPick} onClose={closeSelection} />
        )}

        {picked && !selected && !relation && (
          <MissingBar
            graph={graph}
            missing={picked}
            canEdit={canEdit}
            onAdd={() => setAddReq({ personId: picked.childId, relation: "parent", gender: picked.gender, missingIn: picked.unionIds })}
            onDescribe={canEdit && graph.aiEnabled ? setDescribeFor : undefined}
            onClose={closeSelection}
          />
        )}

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
            onClose={() => {
              // minimizar é escolher o painel fechado: deixa de estar fixado
              setDetails(false);
              pin(false);
            }}
            pinned={isMobile ? undefined : pinned}
            onPin={pin}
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
              setMissingPick(null);
              requestAnimationFrame(() => rf.fitView({ nodes: ids.map((id) => ({ id })), padding: 0.25, maxZoom: 1, duration: 500 }));
            }}
          />
        )}

        {addReq && (
          <QuickAddDialog
            graph={graph}
            {...addReq}
            onPickInTree={({ exclude, ...state }) => {
              setAddPicking({ req: { ...addReq, restore: undefined }, state, exclude });
              setAddReq(null);
              closeSelection();
            }}
            onClose={() => setAddReq(null)}
            onCreated={(id) => {
              focusNext.current = id;
              setMissingPick(null);
              setSelectedId(id);
            }}
          />
        )}
      </div>
    </TreeActionsContext.Provider>
  );
}

function SearchBox({ graph, onPick, onLocateRoot }: { graph: TreeGraph; onPick: (id: string) => void; onLocateRoot: () => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const results = q ? searchPersons(graph.persons, q).slice(0, 8) : [];
  // quantas pessoas tem a árvore, sem ocupar mais espaço no ecrã (no telemóvel, mais curto para caber)
  const isMobile = useIsMobile();
  const n = graph.persons.length.toLocaleString("pt-PT");
  const placeholder = graph.persons.length < 2 ? "Procurar…" : isMobile ? `Procurar · ${n} pessoas` : `Procurar entre ${n} pessoas…`;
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
          placeholder={placeholder}
          className="pl-9 shadow-sm text-ellipsis"
        />
        {open && results.length > 0 && (
          <ul className="absolute mt-1 w-full bg-card border border-line rounded-xl shadow-lg py-1 max-h-80 overflow-y-auto">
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
                  {nameWithNickname(p)}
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
          className="h-11 w-11 sm:h-10 sm:w-10 shrink-0 grid place-items-center rounded-xl bg-card border border-line shadow-sm hover:bg-paper cursor-pointer"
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
      <div className="w-full max-w-sm bg-card rounded-3xl border border-line shadow-xl p-6">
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
        Fica na árvore sem ligação. Mais tarde, escolha-a na árvore e use os botões + para indicar o parentesco.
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

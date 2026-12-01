/**
 * Texto corrido de cada pessoa no livro, escrito pela IA a partir das notas e dos factos.
 * Fica guardado (book_texts) e só é escrito de novo quando os dados de onde vem mudam.
 */
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { FACT_LABELS, fullName, type Person, type PersonFact, type TreeGraph } from "@familia/shared";
import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";
import { aiEnabled, getClient } from "../ai";
import { db } from "../db";
import { bookTexts } from "../db/schema";
import { EVENT_KINDS, type PersonText, type StoryEvent } from "./model";

/** Escrever texto corrido não precisa do Opus, que fica para interpretar as descrições (ai.ts). */
const MODEL = "claude-sonnet-5-5";

/** Mudar quando o pedido à IA mudar: os textos guardados são todos escritos de novo. */
const VERSION = "2";

const Output = z.object({
  story: z.string().describe("O texto do livro sobre a pessoa"),
  events: z.array(
    z.object({
      year: z.number().int(),
      month: z.number().int().nullable(),
      day: z.number().int().nullable(),
      approximate: z.boolean().describe('true para "por volta de", "cerca de", "anos 60"…'),
      kind: z.enum(EVENT_KINDS),
      with: z.string().nullable().describe("Código R… da outra pessoa, se for um dos familiares listados"),
      place: z.string().nullable().describe("Só o nome do lugar"),
      text: z.string().describe("Uma frase curta no presente, com o nome da pessoa, para a cronologia"),
    }),
  ),
});

const SYSTEM = `Escreves o texto de cada pessoa num livro impresso com a história de uma família de Moçambique, para ser lido pela família — avós, netos, primos. Logo antes do teu texto, o livro já tem um parágrafo com os pais, a data e o local de nascimento e de falecimento, com quem casou e os filhos. O teu texto conta a vida da pessoa a partir das notas e factos que a família registou.

## story
O objetivo é um texto agradável de ler, como um familiar a contar a vida de alguém — não uma ficha nem uma lista de factos.
- Liga as informações numa narrativa: segue a ordem da vida (infância, estudos, trabalho, casamento, mudanças de terra, últimos anos) quando dá para perceber, junta na mesma frase o que anda junto ("Depois de estudar na Beira, foi trabalhar para os Caminhos de Ferro, onde ficou até 1985.") e usa ligações naturais ("mais tarde", "anos depois", "foi aí que", "nessa altura").
- Informações soltas (línguas, religião, gostos, curiosidades) entram no ponto da história onde fazem sentido, ou juntam-se numa frase que flua ("Católica, falava português e chuabo, e era ela quem organizava as festas da família."). Nunca as deixes no fim em frases curtas seguidas.
- Varia o início das frases: não comeces todas pelo nome nem por "Ele"/"Ela". Uma frase por facto, umas atrás das outras, é exatamente o que não queremos.
- Palavras do dia a dia, como se fala em família: "casou com", "a mulher", "o marido", "o casal", "os filhos", "trabalhou como", "viveu em", "estudou em". Nunca "cônjuge", "progenitor", "união", "naturalidade", "residência", "ocupação", nem os nomes das categorias dos factos ("Profissão:", "Religião:").
- Usa todas as informações das notas e dos factos, sem deixar nenhuma de fora — e nada mais. As ligações entre frases podem ser tuas; os factos não. Nunca inventes datas, locais, motivos, sentimentos, qualidades, nem contexto histórico, e não estendas a outras pessoas o que as notas dizem só desta (se ele se mudou, não escrevas "mudaram-se").
- Não repitas as datas e locais de nascimento e falecimento, nem enumeres pais, marido/mulher e filhos: já estão no parágrafo de cima. Refere familiares quando as notas falam deles (casamentos, divórcios, gémeos, "primeira mulher de…").
- Quando a família indica a fonte ("segundo Roque Abdula") ou há versões diferentes, mantém isso com naturalidade: "casou com Ivo Mahel em 2002 (há também registo de 2001)". Correcções de registo ("antes estava registado 2001") são versões diferentes, não acontecimentos.
- "Nome escrito também como X" → "O nome aparece também escrito como X." "Nome completo: X" → refere o nome completo.
- Terceira pessoa, em português de Moçambique (norma europeia), tom caloroso e simples. Sem elogios que não estejam nas notas. Concorda o género com a pessoa.
- Pretérito para o que aconteceu; presente só quando as notas o usam ("vive em Portugal").
- Tamanho proporcional ao que há para contar: com uma ou duas informações, uma ou duas frases bem escritas chegam; não enchas com frases vazias. Um só parágrafo, salvo quando há muito para contar: aí vários (separados por uma linha em branco), cada um sobre uma fase ou um tema da vida.
- Nunca escrevas "pouco se sabe", "não há registo" nem comentes o que falta. Sem títulos, listas, markdown, nem aspas à volta do texto.

## events
Os acontecimentos com data (pelo menos o ano) referidos nas notas e factos: casamentos, divórcios, mudanças de terra, trabalho, estudos e outros.
- year; month e day só se forem ditos; approximate true para datas aproximadas ("por volta de 1995"; "nos anos 60" → 1960 aproximado).
- with: o código R… da outra pessoa quando é um dos familiares listados (ex.: com quem casou); senão null.
- place: só o nome do lugar, como foi escrito.
- text: uma frase curta no presente, com o nome da pessoa, para uma cronologia: "Abdul Gani casa com Amina Karolia, em Macovane."
- Não incluas o nascimento nem o falecimento quando a data já está nos dados da pessoa. O que não tem data fica só no story.`;

const GENDER = { male: "homem", female: "mulher", unknown: "género não indicado" } as const;

/** Texto enviado à IA (e base do hash): a pessoa, os familiares com códigos R…, factos e notas. */
function describe(p: Person, graph: Pick<TreeGraph, "persons" | "unions">, facts: PersonFact[]) {
  const byId = new Map(graph.persons.map((x) => [x.id, x]));
  const parentU = graph.unions.find((u) => u.children.includes(p.id));
  const own = graph.unions.filter((u) => u.partnerA === p.id || u.partnerB === p.id);
  const groups: [string, (string | null)[]][] = [
    ["Pais", parentU ? [parentU.partnerA, parentU.partnerB] : []],
    ["Casou com", own.map((u) => (u.partnerA === p.id ? u.partnerB : u.partnerA))],
    ["Filhos", own.flatMap((u) => u.children)],
    ["Irmãos", parentU ? parentU.children.filter((c) => c !== p.id) : []],
  ];
  const codes = new Map<string, string>();
  const lines = [
    `Pessoa: ${fullName(p)}${p.nickname ? ` (conhecido/a por «${p.nickname}»)` : ""}, ${GENDER[p.gender]}`,
    `Nascimento: ${[p.birthDate, p.birthPlace].filter(Boolean).join(", ") || "não registado"}`,
    `Falecimento: ${[p.deathDate, p.deathPlace].filter(Boolean).join(", ") || "não registado"}`,
  ];
  for (const [label, ids] of groups) {
    const list = [...new Set(ids.filter((x): x is string => !!x && byId.has(x)))];
    if (!list.length) continue;
    for (const id of list) if (!codes.has(id)) codes.set(id, `R${codes.size + 1}`);
    lines.push(`${label}: ${list.map((id) => `${codes.get(id)} ${fullName(byId.get(id)!)}`).join("; ")}`);
  }
  const mine = facts.filter((f) => f.personId === p.id);
  if (mine.length)
    lines.push("", "Factos:", ...mine.map((f) => `- ${FACT_LABELS[f.kind]}: ${f.text}${f.period ? ` (${f.period})` : ""}${f.place ? ` — ${f.place}` : ""}`));
  if (p.notes?.trim()) lines.push("", "Notas:", p.notes.trim());
  return { text: lines.join("\n"), codes };
}

const hasMaterial = (p: Person, facts: PersonFact[]) => !!p.notes?.trim() || facts.some((f) => f.personId === p.id);

/**
 * Textos de todas as pessoas com notas ou factos: os guardados que ainda servem, e os outros escritos
 * agora. Sem IA configurada, ou se falhar para alguém, essa pessoa fica sem texto (o livro mostra
 * então os factos e as notas tal como foram registados).
 */
export async function personTexts(treeId: string, graph: Pick<TreeGraph, "persons" | "unions">, facts: PersonFact[]) {
  const out = new Map<string, PersonText>();
  const stored = new Map((await db.select().from(bookTexts).where(eq(bookTexts.treeId, treeId))).map((r) => [r.personId, r]));
  const todo: { p: Person; input: ReturnType<typeof describe>; hash: string }[] = [];
  for (const p of graph.persons) {
    if (!hasMaterial(p, facts)) continue;
    const input = describe(p, graph, facts);
    const hash = createHash("sha256").update(`${VERSION}\n${MODEL}\n${input.text}`).digest("hex");
    const row = stored.get(p.id);
    if (row?.hash === hash) out.set(p.id, { story: row.story, events: row.events as StoryEvent[] });
    else todo.push({ p, input, hash });
  }
  if (!todo.length || !aiEnabled()) return out;

  let failed = 0;
  const work = async ({ p, input, hash }: (typeof todo)[number]) => {
    try {
      const text = await write(input.text, input.codes);
      out.set(p.id, text);
      await db
        .insert(bookTexts)
        .values({ personId: p.id, treeId, hash, story: text.story, events: text.events, model: MODEL })
        .onConflictDoUpdate({ target: bookTexts.personId, set: { hash, story: text.story, events: text.events, model: MODEL, createdAt: new Date() } });
    } catch (e) {
      failed++;
      console.error(`Livro: texto de ${fullName(p)} falhou:`, e instanceof Error ? e.message : e);
    }
  };
  // poucos pedidos de cada vez
  const queue = [...todo];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) await work(queue.shift()!);
  }));
  console.log(`Livro: ${todo.length - failed} textos escritos, ${out.size - (todo.length - failed)} reaproveitados${failed ? `, ${failed} falharam` : ""}`);
  return out;
}

async function write(input: string, codes: Map<string, string>): Promise<PersonText> {
  const res = await getClient().beta.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(Output) },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: input }],
  });
  if (res.stop_reason === "refusal") throw new Error("pedido recusado");
  const out = res.parsed_output;
  if (!out?.story.trim()) throw new Error("resposta inválida");
  const byCode = new Map([...codes].map(([id, c]) => [c, id]));
  const thisYear = new Date().getFullYear();
  const events: StoryEvent[] = out.events
    .filter((e) => e.year >= 1600 && e.year <= thisYear + 1 && e.text.trim())
    .map((e) => {
      const month = e.month && e.month >= 1 && e.month <= 12 ? e.month : null;
      return {
        year: e.year,
        month,
        day: month && e.day && e.day >= 1 && e.day <= 31 ? e.day : null,
        approximate: e.approximate,
        kind: e.kind,
        with: (e.with && byCode.get(e.with)) || null,
        place: e.place?.trim() || null,
        text: e.text.trim(),
      };
    });
  return { story: out.story.trim(), events };
}

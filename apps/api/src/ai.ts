import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  fullName,
  GENDERS,
  RELATIONS,
  UPDATE_FIELDS,
  FACT_KINDS,
  FACT_LABELS,
  type DescribePlan,
  type Person,
  type PersonFact,
  type PlanFact,
  type PlanRelation,
  type TreeGraph,
} from "@familia/shared";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

export const MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
export function getClient() {
  if (!aiEnabled()) throw new HTTPException(503, { message: "A descrição por IA não está configurada" });
  return (client ??= new Anthropic());
}

// ---------- Limite simples por utilizador (memória do processo) ----------
const recent = new Map<string, number[]>();
export function checkRate(userId: string, max = 20, windowMs = 10 * 60_000) {
  const now = Date.now();
  const list = (recent.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new HTTPException(429, { message: "Muitas descrições seguidas. Tente daqui a alguns minutos." });
  list.push(now);
  recent.set(userId, list);
}

// ---------- O que a IA devolve ----------
// Pessoas existentes são "P1", "P2"…; pessoas novas "N1", "N2"… (o servidor traduz para ids).
const AiPlan = z.object({
  summary: z.string().describe("Uma frase curta e calorosa, em português, a resumir o que percebeu"),
  newPeople: z.array(
    z.object({
      ref: z.string().describe('"N1", "N2", …'),
      firstName: z.string(),
      lastName: z.string().nullable(),
      nickname: z.string().nullable().describe("Alcunha ou nome por que é conhecido(a) na família, sem aspas"),
      gender: z.enum(GENDERS),
      birthDate: z.string().nullable().describe("AAAA, AAAA-MM ou AAAA-MM-DD"),
      deathDate: z.string().nullable().describe("AAAA, AAAA-MM ou AAAA-MM-DD"),
      birthPlace: z.string().nullable(),
      deathPlace: z.string().nullable(),
      notes: z.string().nullable().describe("Campo genérico: o que não cabe em nenhum outro campo nem em facts"),
      possibleMatch: z.string().nullable().describe("Código P… de alguém da árvore que talvez seja a mesma pessoa"),
    }),
  ),
  relations: z.array(
    z.object({
      who: z.string().describe("P… ou N…"),
      is: z.enum(RELATIONS),
      of: z.string().describe("P… ou N…"),
    }),
  ),
  updates: z.array(
    z.object({
      who: z.string().describe("P… de uma pessoa que já existe"),
      field: z.enum(UPDATE_FIELDS),
      value: z.string().nullable(),
    }),
  ),
  facts: z.array(
    z.object({
      who: z.string().describe("P… ou N…"),
      kind: z.enum(FACT_KINDS),
      text: z.string().describe("O facto numa frase curta, em português"),
      period: z.string().nullable().describe('Quando, como foi dito: "1970–1985", "desde 2005", "nos anos 60"'),
      place: z.string().nullable(),
    }),
  ),
  doubts: z.array(z.string()).describe("O que não percebeu ou falta saber, em português simples"),
});

const SYSTEM = `És o assistente de uma app de árvore genealógica usada por famílias em Moçambique, muitas vezes por pessoas sem experiência em tecnologia. A pessoa descreve, em texto livre e em português, a família de alguém da árvore — quem são os parentes, e também a vida dessas pessoas. O teu trabalho é traduzir essa descrição num plano estruturado. Não gravas nada: a pessoa vai rever e confirmar o plano antes de ser aplicado.

## Relações
Só existem quatro relações básicas, sempre no formato "who é <is> de of":
- parent: who é pai ou mãe de of
- child: who é filho ou filha de of
- partner: who é cônjuge (casado/a, companheiro/a, pai/mãe dos filhos em comum) de of
- sibling: who é irmão ou irmã de of (ligar como irmão faz com que passe a ter os mesmos pais que of já tem registados)

Cada pessoa tem no máximo dois pais. Os filhos de um casal ficam ligados aos dois: "têm dois filhos, Ali e Fátima" dá quatro relações (cada filho child de cada um dos pais), e o casal em si dá uma relação partner.

Relações compostas (avô/avó, neto/a, tio/a, sobrinho/a, primo/a, cunhado/a, sogro/a, genro, nora, enteado/a, padrasto, madrasta, meio-irmão) traduzem-se em relações básicas passando pelas pessoas intermédias. Se a pessoa intermédia já está na árvore, usa-a. Se não está e o texto não a nomeia, não inventes ninguém: explica em doubts o que falta (ex.: "Para ligar a avó Amina, diga se é mãe do pai ou da mãe do Akil").

## Pessoas
- A lista de pessoas da árvore vem com códigos P1, P2, …, os seus dados e as relações que já têm.
- Menções no formato @[Nome](P7) referem-se com certeza a essa pessoa.
- Menções @Nome sem código são pessoas novas, escolhidas explicitamente pelo utilizador.
- Nomes sem @: usa uma pessoa existente só se for claramente a mesma (mesmo nome ou mesma alcunha, e coerente com idades e relações). Na dúvida, cria uma pessoa nova e indica em possibleMatch o P… parecido.
- Pronomes e expressões como "ele", "ela", "os pais dele", "a esposa" referem-se à pessoa em foco, salvo se o texto disser outra coisa.
- "eu", "meu", "minha" referem-se a quem está a escrever (indicado no pedido). Se essa pessoa não estiver clara na árvore, pergunta em doubts.
- Pessoas novas: códigos N1, N2, … Separa nome próprio e apelido como é costume em Moçambique (o último nome é normalmente o apelido; nomes compostos como "Abdul Gani" ficam no nome próprio). Não repitas a mesma pessoa nova duas vezes.
- Género: deduz das palavras (filha, irmã, mãe, esposa → female; filho, irmão, pai, marido → male) ou de nomes inequívocos; caso contrário "unknown".

## A vida das pessoas — onde vai cada informação
Extrai tudo o que o texto diz sobre cada pessoa (a pessoa em foco e qualquer outra mencionada) e põe cada informação no sítio mais específico:
1. Campos da pessoa: nickname (alcunha, ou nome por que é conhecido/a na família: "o Zinho", "conhecida por Najú", "chamavam-lhe Chiquito"; só o nome, sem aspas), birthDate, deathDate (AAAA, AAAA-MM ou AAAA-MM-DD), birthPlace (onde nasceu), deathPlace (onde morreu/faleceu). Para pessoas novas preenche-os em newPeople; para pessoas que já existem usa updates — só se o texto o diz claramente e é diferente do que já está registado.
2. facts, um por informação, com o tipo:
   - occupation: profissão, trabalho, ofício, cargo ("era professor primário", "teve uma machamba", "trabalhou nos Caminhos de Ferro")
   - residence: onde viveu ou vive ("viveu na Beira de 1970 a 1985", "mudou-se para Maputo")
   - education: escola, estudos, formação
   - religion: religião, igreja, mesquita, fé
   - story: histórias, episódios, curiosidades, factos engraçados, traços de personalidade, gostos ("ganhava sempre ao xadrez", "fazia a melhor matapa da família")
   Em cada facto: text numa frase curta e natural, period (quando, tal como foi dito, ou null) e place (onde, ou null). Não repitas factos que a pessoa já tem registados.
3. Campo genérico (notes): tudo o resto que não cabe em nenhum dos anteriores (ex.: línguas que falava, causa de morte, outros detalhes). Para pessoas novas vai em newPeople.notes; para pessoas existentes vai em updates com field "notes" (é acrescentado ao que já lá está, nunca substitui). Nunca percas informação: se não sabes onde pôr algo, vai para notes.
Nunca inventes datas, locais ou factos que o texto não diga.

## Regras
- Ordem: lista newPeople e relations pela ordem em que as pessoas aparecem no texto. A ordem dos irmãos na árvore é a ordem em que os filhos são citados (ex.: "Filhos: Zuleika, Firosa, Salma" → Zuleika primeiro), por isso nunca a alteres.
- Não repitas relações que já existem na árvore.
- Nunca crias contradições (ninguém é antepassado de si próprio; um casal não é também pai/filho).
- Se o texto não tiver nada sobre família nem sobre as pessoas, devolve listas vazias e explica em doubts.
- doubts: só o que impede ligar alguém corretamente (ex.: de que lado é a avó). Não perguntes por datas, apelidos ou outros dados opcionais em falta — a pessoa pode acrescentá-los depois. Normalmente 0 a 2 dúvidas.
- summary e doubts em português de Moçambique, frases curtas, tom simpático e simples, sem jargão técnico.`;

const GENDER_PT = { male: "homem", female: "mulher", unknown: "género desconhecido" } as const;

/** Descreve a árvore para a IA, com códigos curtos em vez de ids. */
function treeContext(graph: Pick<TreeGraph, "persons" | "unions">, facts: PersonFact[]) {
  const code = new Map(graph.persons.map((p, i) => [p.id, `P${i + 1}`]));
  const name = (id: string | null) => (id ? `${code.get(id)} ${fullName(graph.persons.find((p) => p.id === id)!)}` : "");
  const lines = graph.persons.map((p) => {
    const parentU = graph.unions.find((u) => u.children.includes(p.id));
    const parents = parentU ? [parentU.partnerA, parentU.partnerB].filter(Boolean).map(name) : [];
    const own = graph.unions.filter((u) => u.partnerA === p.id || u.partnerB === p.id);
    const partners = own.map((u) => (u.partnerA === p.id ? u.partnerB : u.partnerA)).filter(Boolean).map(name);
    const children = own.flatMap((u) => u.children).map(name);
    const data = [
      p.nickname && `alcunha «${p.nickname}»`,
      GENDER_PT[p.gender],
      p.birthDate && `nasceu ${p.birthDate}`,
      p.birthPlace && `em ${p.birthPlace}`,
      p.deathDate && `faleceu ${p.deathDate}`,
      p.deathPlace && `em ${p.deathPlace}`,
    ].filter(Boolean);
    const rels = [
      parents.length && `pais: ${parents.join(", ")}`,
      partners.length && `cônjuges: ${partners.join(", ")}`,
      children.length && `filhos: ${children.join(", ")}`,
    ].filter(Boolean);
    const known = facts
      .filter((f) => f.personId === p.id)
      .map((f) => `${FACT_LABELS[f.kind]}: ${f.text}${f.period ? ` (${f.period})` : ""}${f.place ? ` — ${f.place}` : ""}`);
    const extra = [...known, p.notes && `outras informações: ${p.notes.replace(/\s+/g, " ").slice(0, 300)}`].filter(Boolean);
    return `${code.get(p.id)}: ${fullName(p)} (${data.join(", ")})${rels.length ? ` — ${rels.join("; ")}` : ""}${
      extra.length ? `\n    ${extra.join("\n    ")}` : ""
    }`;
  });
  return { code, text: lines.join("\n") || "(a árvore ainda está vazia)" };
}

/** Pede à IA o plano para a descrição; devolve-o já com ids reais. Não grava nada. */
export async function interpret(
  graph: Pick<TreeGraph, "persons" | "unions">,
  facts: PersonFact[],
  focus: Person,
  text: string,
  writerName: string,
): Promise<{ plan: Omit<DescribePlan, "descriptionId">; raw: unknown }> {
  const { code, text: ctx } = treeContext(graph, facts);
  const byCode = new Map([...code].map(([id, c]) => [c, id]));
  // menções @[Nome](id) do cliente passam a @[Nome](P7)
  const described = text.replace(/@\[([^\]]+)\]\(([^)]+)\)/g, (_m, n, id) => (code.has(id) ? `@[${n}](${code.get(id)})` : `@${n}`));

  const res = await getClient().beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(AiPlan) },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: `## Árvore atual\n${ctx}\n\n## Pessoa em foco\n${code.get(focus.id)} ${fullName(focus)}\n\n## Quem escreve\n${writerName}\n\n## Descrição\n${described}`,
      },
    ],
  });

  if (res.stop_reason === "refusal") throw new HTTPException(422, { message: "Não foi possível interpretar esta descrição. Tente escrever de outra forma." });
  const plan = res.parsed_output;
  if (!plan) throw new HTTPException(502, { message: "A IA não devolveu uma resposta válida. Tente de novo." });

  // ---------- traduz códigos para ids e descarta o que não for válido ----------
  const newRefs = new Map<string, string>();
  const dateOk = (d: string | null) => (d && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(d) ? d : null);
  const clean = (v: string | null) => v?.trim() || null;
  // a IA às vezes devolve a alcunha entre aspas
  const nick = (v: string | null) => clean(v?.replace(/^\s*["“«']+|["”»']+\s*$/g, "") ?? null);
  const newPeople = plan.newPeople
    .filter((n) => /^N\d+$/.test(n.ref) && n.firstName.trim() && !newRefs.has(n.ref))
    .map((n) => {
      newRefs.set(n.ref, `new:${n.ref}`);
      return {
        ref: `new:${n.ref}`,
        firstName: n.firstName.trim(),
        lastName: clean(n.lastName),
        nickname: nick(n.nickname),
        gender: n.gender,
        birthDate: dateOk(n.birthDate),
        deathDate: dateOk(n.deathDate),
        birthPlace: clean(n.birthPlace),
        deathPlace: clean(n.deathPlace),
        notes: clean(n.notes),
        possibleMatch: (n.possibleMatch && byCode.get(n.possibleMatch)) || null,
      };
    });
  const resolve = (c: string) => byCode.get(c) ?? newRefs.get(c);
  const relations: PlanRelation[] = [];
  for (const r of plan.relations) {
    const who = resolve(r.who);
    const of = resolve(r.of);
    if (!who || !of || who === of) continue;
    if (relations.some((x) => x.who === who && x.is === r.is && x.of === of)) continue;
    relations.push({ who, is: r.is, of });
  }
  const updates = plan.updates
    .map((u) => ({ personId: byCode.get(u.who), field: u.field, value: u.field === "nickname" ? nick(u.value) : u.value }))
    .filter((u): u is DescribePlan["updates"][number] => !!u.personId)
    .filter((u) => (u.field === "birthDate" || u.field === "deathDate" ? u.value === null || !!dateOk(u.value) : true))
    .filter((u) => (u.field === "gender" ? (GENDERS as readonly (string | null)[]).includes(u.value) : true));
  const planFacts: PlanFact[] = plan.facts
    .map((f) => ({ who: resolve(f.who), kind: f.kind, text: f.text.trim(), period: clean(f.period), place: clean(f.place) }))
    .filter((f): f is PlanFact => !!f.who && !!f.text);

  return {
    plan: { summary: plan.summary, newPeople, relations, updates, facts: planFacts, doubts: plan.doubts },
    raw: plan,
  };
}

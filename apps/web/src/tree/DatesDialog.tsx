import { nameWithNickname, type Person, type TreeGraph } from "@familia/shared";
import { formatDate } from "../lib/dates";
import { useMemo, useState } from "react";
import { Modal, Segmented } from "../components/ui";
import { Avatar } from "./nodes";

/** Quantos dias à frente se mostram. */
const DAYS_AHEAD = 30;
/** Sem data de falecimento e acima desta idade, não se sabe se ainda é viva: o aniversário não aparece. */
const MAX_AGE = 100;

interface Upcoming {
  person: Person;
  /** dias até à data (0 = hoje) */
  days: number;
  /** a data deste ano (ou do próximo), "aaaa-mm-dd" */
  date: string;
  /** anos que faz, ou anos desde o falecimento */
  years: number;
  /** a data registada (nascimento ou falecimento), "aaaa-mm-dd" */
  original: string;
}

/** Hoje em Maputo, "aaaa-mm-dd". */
const todayInMaputo = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Maputo" });

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Próxima vez (a partir de hoje) que calha o dia e mês desta data completa; null se a data não for completa. */
function nextOccurrence(stored: string | null, today: string): Omit<Upcoming, "person"> | null {
  if (!stored || !/^\d{4}-\d{2}-\d{2}$/.test(stored)) return null;
  const [y, m, d] = stored.split("-").map(Number);
  const on = (year: number) => {
    // 29 de fevereiro festeja-se a 28 nos anos que não são bissextos
    const day = m === 2 && d === 29 && !isLeap(year) ? 28 : d;
    return `${year}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  const thisYear = +today.slice(0, 4);
  let date = on(thisYear);
  if (date < today) date = on(thisYear + 1);
  const days = dayNumber(date) - dayNumber(today);
  if (days > DAYS_AHEAD) return null;
  return { days, date, years: +date.slice(0, 4) - y, original: stored };
}

function upcoming(persons: Person[], kind: "birth" | "death", today: string): Upcoming[] {
  const out: Upcoming[] = [];
  for (const person of persons) {
    if (kind === "birth" && person.deathDate) continue;
    const u = nextOccurrence(kind === "birth" ? person.birthDate : person.deathDate, today);
    if (!u) continue;
    if (kind === "birth" ? u.years > MAX_AGE : u.years < 1) continue;
    out.push({ ...u, person });
  }
  return out.sort((a, b) => a.days - b.days || nameWithNickname(a.person).localeCompare(nameWithNickname(b.person)));
}

const when = (days: number) => (days === 0 ? "Hoje" : days === 1 ? "Amanhã" : `Daqui a ${days} dias`);
const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const yearsWord = (n: number) => `${n} ${n === 1 ? "ano" : "anos"}`;

// calendário lunar islâmico (Hijri): a conversão é a do browser (Umm al-Qura); os nomes dos meses são
// os nossos, porque cada browser os escreve à sua maneira
const HIJRI_MONTHS = [
  "Muharram",
  "Safar",
  "Rabi al-Awwal",
  "Rabi al-Thani",
  "Jumada al-Ula",
  "Jumada al-Akhira",
  "Rajab",
  "Shaban",
  "Ramadão",
  "Shawwal",
  "Dhul-Qada",
  "Dhul-Hijja",
];
const hijriFormat = (() => {
  try {
    const f = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });
    return f.resolvedOptions().calendar === "islamic-umalqura" ? f : null;
  } catch {
    return null;
  }
})();
/** "aaaa-mm-dd" → "19 Safar 1374"; vazio se o browser não souber converter. */
function hijri(iso: string) {
  if (!hijriFormat) return "";
  const parts = hijriFormat.formatToParts(new Date(`${iso}T12:00:00Z`));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const [d, m, y] = [get("day"), get("month"), get("year")];
  return d && m && y ? `${d} ${HIJRI_MONTHS[m - 1]} ${y}` : "";
}

/** Data gregoriana e a lunar ao lado; cada uma inteira, a quebrar de linha só entre as duas. */
const Both = ({ greg, lunar }: { greg: string; lunar: string }) => (
  <>
    <span className="whitespace-nowrap">{greg}</span>
    {lunar && (
      <>
        {" · "}
        <span className="whitespace-nowrap">{lunar}</span>
      </>
    )}
  </>
);

/** Datas: aniversários e falecimentos dos próximos 30 dias. Tocar numa pessoa mostra-a na árvore. */
export function DatesDialog({ graph, onPick, onClose }: { graph: TreeGraph; onPick: (personId: string) => void; onClose: () => void }) {
  const [tab, setTab] = useState<"birth" | "death">("birth");
  const today = todayInMaputo();
  const births = useMemo(() => upcoming(graph.persons, "birth", today), [graph.persons, today]);
  const deaths = useMemo(() => upcoming(graph.persons, "death", today), [graph.persons, today]);
  const list = tab === "birth" ? births : deaths;
  const count = (n: number) => (n ? ` (${n})` : "");

  return (
    <Modal title="Datas" onClose={onClose}>
      <div className="mb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "birth", label: `Aniversários${count(births.length)}` },
            { value: "death", label: `Falecimentos${count(deaths.length)}` },
          ]}
        />
      </div>
      {list.length ? (
        <ul className="space-y-1">
          {list.map((u) => (
            <li key={u.person.id}>
              <button
                onClick={() => onPick(u.person.id)}
                className="w-full flex items-start gap-3 px-2 py-2.5 rounded-xl hover:bg-paper text-left cursor-pointer"
              >
                <Avatar person={u.person} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <p className="font-medium truncate flex-1">{nameWithNickname(u.person)}</p>
                    <p className={u.days === 0 ? "text-sm font-medium text-brand shrink-0" : "text-sm shrink-0"}>{when(u.days)}</p>
                  </div>
                  <p className="text-sm text-muted">
                    {tab === "birth" ? `Faz ${yearsWord(u.years)}` : `Faz ${yearsWord(u.years)} que partiu`}
                  </p>
                  <p className="text-xs mt-1">
                    {longDate(u.date)}
                  </p>
                  <p className="text-xs text-muted">
                    <Both greg={`${tab === "birth" ? "Nasceu" : "Faleceu"} a ${formatDate(u.original)}`} lunar={hijri(u.original)} />
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          {tab === "birth" ? "Nenhum aniversário nos próximos 30 dias." : "Nenhuma data de falecimento nos próximos 30 dias."}
        </p>
      )}
      <p className="text-xs text-muted mt-6">
        {tab === "birth"
          ? "Aparecem as pessoas com o dia, mês e ano de nascimento registados."
          : "Aparecem as pessoas com o dia, mês e ano de falecimento registados."}
        {hijriFormat && " As datas do calendário Hijri são calculadas e podem diferir um dia da lua vista."}
      </p>
    </Modal>
  );
}

/** "21/03/1950" | "03/1950" | "1950" | "1950-03-21" → formato guardado ("1950-03-21", "1950-03", "1950"). */
export function parseDate(input: string): string | null | undefined {
  const s = input.trim().replace(/\s+/g, "/");
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/))) return build(m[1], m[2], m[3]);
  if ((m = s.match(/^(?:(\d{1,2})[/.-])?(\d{1,2})[/.-](\d{4})$/))) return build(m[3], m[2], m[1]);
  // só dígitos (teclado numérico do telemóvel não tem "/"): ddmmaaaa, mmaaaa, ou aaaammdd
  if ((m = s.match(/^(\d{2})(\d{2})(\d{4})$/))) return build(m[3], m[2], m[1]) ?? build(s.slice(0, 4), s.slice(4, 6), s.slice(6));
  if ((m = s.match(/^(\d{2})(\d{4})$/))) return build(m[2], m[1]);
  return undefined; // inválido
}

function build(y: string, mo?: string, d?: string) {
  const mm = mo ? Number(mo) : undefined;
  const dd = d ? Number(d) : undefined;
  if (mm !== undefined && (mm < 1 || mm > 12)) return undefined;
  if (dd !== undefined && (dd < 1 || dd > 31)) return undefined;
  return [y, mm && String(mm).padStart(2, "0"), dd && String(dd).padStart(2, "0")].filter(Boolean).join("-");
}

export function formatDate(stored: string | null | undefined) {
  if (!stored) return "";
  const [y, m, d] = stored.split("-");
  return [d, m, y].filter(Boolean).join("/");
}

/** Valor para <input type="date">: data completa, ou 1 de janeiro do ano para o calendário abrir no ano certo. */
export function toPickerValue(text: string) {
  const d = parseDate(text);
  if (!d) return "";
  const [y, m = "01", day = "01"] = d.split("-");
  return `${y}-${m}-${day}`;
}

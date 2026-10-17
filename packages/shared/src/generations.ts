// Sem dependências (sem zod): também entra no worker do desenho.
import type { Union } from "./index";

/**
 * Ligações pai/mãe → filho impossíveis de desenhar por gerações: alguém ficaria ao mesmo tempo acima
 * e abaixo da mesma pessoa (ex.: filha da mulher do próprio filho). Os casais e os irmãos sem pais
 * ficam sempre na mesma linha; as ligações a filhos entram pela ordem dos dados e fica de fora cada
 * uma que fecharia um ciclo (o filho já chega ao pai/mãe). Devolve "uniãoId:filhoId".
 */
export function impossibleChildLinks(unions: Union[]): Set<string> {
  const next = new Map<string, string[]>();
  const edge = (a: string, b: string) => next.set(a, [...(next.get(a) ?? []), b]);
  const partnersOf = (u: Union) => [u.partnerA, u.partnerB].filter((p): p is string => !!p);
  for (const u of unions) {
    const ps = partnersOf(u);
    const same = ps.length ? (ps.length === 2 ? ps : []) : u.children;
    for (let i = 1; i < same.length; i++) {
      edge(same[0], same[i]);
      edge(same[i], same[0]);
    }
  }
  const reaches = (from: string, targets: string[]) => {
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length) {
      const cur = stack.pop()!;
      if (targets.includes(cur)) return true;
      for (const to of next.get(cur) ?? []) if (!seen.has(to)) seen.add(to), stack.push(to);
    }
    return false;
  };
  const out = new Set<string>();
  for (const u of unions) {
    const ps = partnersOf(u);
    for (const c of u.children) {
      if (ps.length && reaches(c, ps)) out.add(`${u.id}:${c}`);
      else ps.forEach((p) => edge(p, c));
    }
  }
  return out;
}

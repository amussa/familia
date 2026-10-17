// Sem dependências (sem zod): também entra no worker do desenho.
import type { Person, Union } from "./index";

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

/**
 * Geração relativa de cada pessoa, percorrendo a família em todas as direções a partir de alguém:
 * cônjuge e irmão = mesma geração, pai/mãe = uma acima, filho = uma abaixo. Assim dois ramos
 * ligados por um casamento ficam alinhados entre si (os irmãos de cada cônjuge na mesma linha).
 */
function relativeGenerations(persons: Person[], unions: Union[]) {
  const links = new Map<string, { to: string; d: number }[]>(persons.map((p) => [p.id, []]));
  const link = (a: string, b: string, d: number) => {
    links.get(a)?.push({ to: b, d });
    links.get(b)?.push({ to: a, d: -d });
  };
  for (const u of unions) {
    const ps = [u.partnerA, u.partnerB].filter((p): p is string => !!p);
    if (ps.length === 2) link(ps[0], ps[1], 0);
    for (const c of u.children) ps.forEach((p) => link(p, c, 1));
    // irmãos (também sem pais conhecidos) na mesma geração
    for (let i = 1; i < u.children.length; i++) link(u.children[0], u.children[i], 0);
  }
  const gen = new Map<string, number>();
  for (const start of persons) {
    if (gen.has(start.id)) continue;
    gen.set(start.id, 0);
    const queue = [start.id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const { to, d } of links.get(cur) ?? []) {
        if (gen.has(to)) continue; // casamentos entre gerações: o primeiro caminho decide, o ajuste abaixo corrige
        gen.set(to, gen.get(cur)! + d);
        queue.push(to);
      }
    }
  }
  return gen;
}

/**
 * Atribui uma geração a cada pessoa: parte das gerações relativas e só corrige o que for
 * impossível (um filho tem de ficar abaixo dos pais; cônjuges na mesma linha).
 * Ligações de filiação impossíveis (alguém acima e abaixo da mesma pessoa) não contam aqui.
 */
export function generations(persons: Person[], unions: Union[]) {
  const bad = impossibleChildLinks(unions);
  if (bad.size)
    unions = unions.map((u) => (u.children.some((c) => bad.has(`${u.id}:${c}`)) ? { ...u, children: u.children.filter((c) => !bad.has(`${u.id}:${c}`)) } : u));
  // sem ciclos impossíveis termina sempre; a descida dos pais pode não terminar (ex.: o único filho
  // casado com um sobrinho) e, nesse caso, fica de fora em vez de empurrar um ramo para o fundo
  return settleGenerations(persons, unions, true) ?? settleGenerations(persons, unions, false)!;
}

/** Corrige as gerações relativas até estabilizarem; null se não estabilizarem (só com `descend`). */
function settleGenerations(persons: Person[], unions: Union[], descend: boolean) {
  const gen = relativeGenerations(persons, unions);
  const get = (id: string | null) => (id ? (gen.get(id) ?? 0) : 0);
  const partnersOf = (u: Union) => [u.partnerA, u.partnerB].filter((p): p is string => !!p);

  let changed = true;
  for (let iter = 0; changed && iter < persons.length * 4 + 10; iter++) {
    changed = false;
    const raise = (id: string, v: number) => {
      if (get(id) < v) {
        gen.set(id, v);
        changed = true;
      }
    };
    for (const u of unions) {
      const ps = partnersOf(u);
      if (ps.length) {
        // cônjuges alinhados e filhos uma geração abaixo
        const pg = Math.max(...ps.map(get));
        ps.forEach((p) => raise(p, pg));
        u.children.forEach((c) => raise(c, pg + 1));
        // pais "descem" até ficarem logo acima do filho mais alto
        if (descend && u.children.length) {
          const cg = Math.min(...u.children.map(get));
          ps.forEach((p) => raise(p, cg - 1));
        }
      } else if (u.children.length) {
        // irmãos sem pais conhecidos ficam alinhados
        const cg = Math.max(...u.children.map(get));
        u.children.forEach((c) => raise(c, cg));
      }
    }
  }
  return changed && descend ? null : gen;
}

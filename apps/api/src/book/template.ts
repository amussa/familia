/**
 * Modelo Typst do livro da família. Lê tudo de data.json (gerado por model.ts): o texto nunca é
 * escrito dentro do código Typst, por isso não há nada a escapar.
 * Tipos de letra: só os que vêm dentro do Typst (Libertinus Serif), iguais no Mac e no servidor.
 */
export const TEMPLATE = String.raw`
#let data = json("data.json")

#let ink = rgb("#2b2118")
#let accent = rgb("#8a5a2b")
#let muted = rgb("#6b6158")
#let rule = rgb("#d8cfc4")

#set document(title: data.title + " — História da família")
#set text(font: "Libertinus Serif", size: 11pt, lang: "pt", region: "pt", fill: ink)
#set par(justify: true, leading: 0.65em, spacing: 0.9em)
#set page(paper: "a4", margin: (inside: 2.4cm, outside: 2cm, top: 2.4cm, bottom: 2.2cm))

// ---------- títulos ----------
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  v(2.5cm)
  block(text(size: 26pt, weight: "regular", fill: accent, it.body))
  v(0.2cm)
  line(length: 3cm, stroke: 0.8pt + accent)
  v(0.9cm)
}
#show heading.where(level: 2): it => block(above: 2em, below: 1em, sticky: true)[
  #text(size: 9.5pt, weight: "regular", tracking: 0.08em, fill: muted, upper(it.body))
  #v(-0.5em)
  #line(length: 100%, stroke: 0.4pt + rule)
]
#show heading.where(level: 3): it => block(above: 1.5em, below: 0.55em, sticky: true, text(size: 13pt, weight: "bold", it.body))

// ---------- referências à página de cada pessoa ----------
#let pg(id) = context {
  let r = query(label(id))
  if r.len() > 0 { str(counter(page).at(r.first().location()).first()) }
}
#let small(body) = text(size: 0.8em, fill: muted, body)
#let pref(r) = [#link(label("p-" + r.id), r.name)#small[~(p.~#pg("p-" + r.id))]]
#let pshort(r) = [#link(label("p-" + r.id), r.name)~#small[#pg("p-" + r.id)]]
#let names(xs) = if xs.len() == 0 { [] } else if xs.len() == 1 { xs.first() } else { xs.slice(0, -1).join(", ") + [ e ] + xs.last() }

// ---------- capa ----------
#page(header: none, footer: none)[
  #v(4.5cm)
  #align(center)[
    #text(size: 10pt, tracking: 0.25em, fill: muted)[HISTÓRIA DA FAMÍLIA]
    #v(0.7cm)
    #text(size: 34pt, fill: accent)[#data.title]
    #v(0.5cm)
    #line(length: 4cm, stroke: 0.8pt + accent)
    #v(0.5cm)
    #text(size: 12pt)[#data.stats]
  ]
  #v(1fr)
  #align(center, text(size: 10.5pt, fill: muted)[#data.edition \ familia.app.co.mz])
]

#set page(
  header: context {
    let p = here().page()
    let opening = query(heading.where(level: 1)).any(h => h.location().page() == p)
    let prev = query(selector(heading.where(level: 1)).before(here()))
    if not opening and prev.len() > 0 {
      set text(size: 8.5pt, fill: muted)
      if calc.even(p) [#data.title #h(1fr)] else [#h(1fr) #prev.last().body]
    }
  },
  footer: context {
    set text(size: 9pt, fill: muted)
    let n = counter(page).display()
    if calc.even(here().page()) [#n #h(1fr)] else [#h(1fr) #n]
  },
)
#counter(page).update(1)

// ---------- abertura ----------
#v(1.5cm)
#text(size: 16pt, fill: accent)[Sobre este livro]
#v(0.4cm)
Este livro reúne o que a família registou na árvore até à data desta edição. As pessoas estão
organizadas por gerações, dos antepassados mais antigos aos mais novos. Dentro de cada geração, os
irmãos aparecem juntos, debaixo do nome dos pais, e quem casou para a família aparece logo a seguir
ao marido ou à mulher.

Os números entre parênteses indicam a página onde cada pessoa está descrita. No fim estão a
cronologia, os lugares por onde a família passou e o índice de nomes.

#v(1cm)
#text(size: 13pt, fill: accent)[Conteúdo]
#v(0.2cm)
#outline(title: none, depth: 1)

// ---------- pessoas ----------
#let entry(e) = {
  // um parágrafo corrido: "Filho de … Nasceu … e faleceu … Casou com …, com quem teve dois filhos: …"
  let lines = ()
  if e.parents.len() > 0 {
    lines.push([#e.parentsWord #names(e.parents.map(pref)).])
  }
  lines += e.sentences
  for u in e.unions {
    let kids = if u.children.len() == 0 { none } else if u.childrenGroup != none {
      [#names(u.children.map(c => c.name))#small[~(p.~#pg(u.childrenGroup))]]
    } else { names(u.children.map(pref)) }
    if u.partner != none {
      lines.push([#u.partnerWord #pref(u.partner)#if kids != none [, #u.childrenWord #kids].])
    } else if kids != none {
      lines.push([#u.childrenWord #kids.])
    }
  }
  let body = {
    [#heading(level: 3)[#e.name#if e.lifespan != "" [#h(0.5em)#text(size: 0.78em, weight: "regular", fill: muted)[#e.lifespan]]]#label("p-" + e.id)]
    if lines.len() > 0 {
      block(below: 0.9em, text(size: 9.8pt, fill: ink, lines.join([ ])))
    }
    for s in e.story {
      par(s)
    }
    for g in e.facts {
      block(above: 0.8em, below: 0.3em, text(size: 9.5pt, fill: muted, smallcaps(g.label)))
      list(tight: true, ..g.items)
    }
    if e.notes.len() > 0 {
      block(above: 0.8em, below: 0.3em, text(size: 9.5pt, fill: muted, smallcaps("Outras informações")))
      for n in e.notes { par(n) }
    }
  }
  if e.photo != none {
    grid(columns: (2.6cm, 1fr), column-gutter: 1em, pad(top: 1.5em, image(e.photo, width: 2.6cm)), body)
  } else { body }
}

#for ch in data.chapters {
  heading(level: 1, ch.title)
  for (i, g) in ch.groups.enumerate() {
    if g.heading != none {
      [#heading(level: 2, g.heading)#label(g.label)]
    } else if i > 0 {
      v(1.2em)
    }
    for e in g.entries { entry(e) }
  }
}

// ---------- cronologia ----------
#if data.chronology.len() > 0 {
  heading(level: 1)[Cronologia]
  columns(2, gutter: 1.4em)[
    #set par(justify: false)
    #set text(size: 9.5pt)
    #for d in data.chronology {
      heading(level: 2, d.decade)
      for day in d.days {
        block(below: 0.6em, breakable: false)[
          *#day.when*
          #for it in day.items [
            \ #it.text#if it.ref != none [#small[~(p.~#pg("p-" + it.ref.id))]]
          ]
        ]
      }
    }
  ]
}

// ---------- lugares ----------
#if data.places.len() > 0 {
  heading(level: 1)[Lugares]
  columns(2, gutter: 1.4em)[
    #set par(justify: false)
    #set text(size: 9.5pt)
    #for pl in data.places {
      block(below: 1em)[
        #text(size: 10.5pt, weight: "bold", fill: accent)[#pl.name]
        #for l in pl.lines [
          \ #emph(l.verb): #names(l.people.map(pshort)).
        ]
      ]
    }
  ]
}

// ---------- índice ----------
#heading(level: 1)[Índice de nomes]
#columns(2, gutter: 1.4em)[
  #set par(justify: false)
  #set text(size: 9.5pt)
  #for it in data.index {
    if it.letter != none {
      block(above: 1em, below: 0.4em, text(size: 11pt, weight: "bold", fill: accent, it.letter))
    }
    block(below: 0.35em)[
      #if it.see != none [#emph(it.name), ver #it.see] else [#it.name]
      #box(width: 1fr, repeat(gap: 0.25em)[.])
      #pg("p-" + it.id)
    ]
  }
]
`;

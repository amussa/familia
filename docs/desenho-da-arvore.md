# Regras do desenho da árvore

Como a app decide onde fica cada pessoa e cada linha. O código está em
[`apps/web/src/tree/layout.ts`](../apps/web/src/tree/layout.ts) (posições) e
[`apps/web/src/tree/edges.tsx`](../apps/web/src/tree/edges.tsx) (linhas).

O desenho é calculado no browser, sempre que a árvore muda, sem bibliotecas externas de layout.

## Prioridades

Quando as regras entram em conflito, ganha a de cima:

1. **Gerações certas**: cada geração numa linha horizontal.
2. **Casais juntos**: os cônjuges nunca ficam separados.
3. **Irmãos juntos**, por data de nascimento quando existe; sem data, pela ordem do texto.
4. **Filhos por baixo dos pais**, o melhor possível.

A regra 4 é a única que pode ceder. Numa família com muitos casamentos entre ramos, há casos
em que não é possível pôr todos os filhos debaixo dos pais sem partir um casal ou um grupo de
irmãos. Nesses casos aceita-se uma linha mais longa ou um cruzamento.

## 1. Gerações

`relativeGenerations()` e `generations()`, em `packages/shared/src/generations.ts` (também usadas pelo livro da família)

- As gerações são calculadas **por parentesco relativo**, percorrendo a família em todas as
  direções a partir de qualquer pessoa:
  - cônjuge e irmão: mesma geração;
  - pai ou mãe: uma geração acima;
  - filho ou filha: uma geração abaixo.
- Assim, dois ramos ligados por um casamento ficam alinhados entre si, mesmo que um deles tenha
  mais antepassados registados.
- Se houver um casamento entre pessoas de gerações diferentes, o cálculo relativo não é
  consistente. Um ajuste final garante que os cônjuges ficam na mesma linha e que um filho fica
  sempre abaixo dos pais.
- **Ligações impossíveis** (`impossibleChildLinks()`, em `packages/shared/src/generations.ts`): se alguém ficasse ao
  mesmo tempo acima e abaixo da mesma pessoa (por exemplo, filha da mulher do próprio filho), não há
  gerações possíveis. Essa ligação a um filho não conta para as gerações (os casais ganham; entre
  ligações a filhos, cede a que vem mais tarde nos dados). O servidor recusa criar ligações novas
  destas. Antes desta regra, o ajuste final descia um ramo inteiro milhares de linhas, para o fundo.
- Os pais sem antepassados descem até ficarem logo acima do filho mais alto. Se isso não estabilizar
  (por exemplo, o único filho casado com um sobrinho), essa descida fica de fora.

## 2. Casais

`coupleBlocks()`, `orderBlock()`

- Cada casal é um **bloco**: os dois cartões lado a lado, a 28 px um do outro (`COUPLE_GAP`).
  O resto do desenho move blocos inteiros, por isso um casal nunca é separado.
- Quem tem vários cônjuges fica **ao centro**, com os cônjuges repartidos pelos dois lados.
  Uma cadeia (A casado com B, B casado com C) é desenhada A, B, C.
- Cada cônjuge fica virado para o lado da **sua própria família**, isto é, para o lado onde estão
  os seus pais. Um cônjuge sem pais na árvore fica do lado de fora do grupo de irmãos do outro.
- No formato vertical, fica em cima o cônjuge da família a que o casal pertence, porque a linha dos
  pais lhe chega por cima. Quem cedeu fica em baixo, e a linha dos pais dele entra pela esquerda.
- O **ponto do casal** (de onde descem os filhos) fica a meio dos dois, 18 px abaixo dos cartões
  (`UNION_DROP`).

## 3. Irmãos

`union_children.position` (base de dados), `orderRows()`

- Os irmãos ficam **juntos** na mesma linha.
- Os irmãos com **data de nascimento** ficam por ordem de nascimento (a convenção em genealogia).
  Trocam de lugar só entre si: quem não tem data fica no lugar da ordem guardada. Uma data só com o
  ano conta como o início desse ano (`birthOrder()`).
- Sem data, a ordem é a **posição guardada** de cada filho:
  - um filho novo fica no fim da lista quando é ligado aos pais;
  - na descrição por IA, a IA lista as pessoas pela ordem em que aparecem no texto, por isso a
    ordem é a do texto;
  - editar uma pessoa (nome, datas, notas) **nunca** altera a posição.
- **Irmãos sem descendência** ficam encostados ao irmão mais próximo que tem família (o da
  esquerda; sem esse, o da direita) e acompanham-no (`cling`, em `layoutPart()`). Antes ficavam por
  baixo do ponto dos pais e, quando esse irmão ia para cima dos seus filhos, ficavam sozinhos longe
  dele: a Katija ficava a 1600 px das irmãs Aissa e Halima, que não têm filhos registados.
- Irmãos sem pais conhecidos (ligados só como irmãos) têm por cima um «?» pai e um «?» mãe (ver
  «Pais em falta»). Os que não têm descendência ficam encostados ao irmão do lado, quando está seguido
  na linha (nada mais os puxa: sem isto ficavam onde calhasse, como o Adamo e o Ismael Amade Aba a
  2800 px da irmã Katija Amade Abá).

## 4. Casais que ligam duas famílias

`orderRows()`

Um casal em que cada cônjuge tem os pais na árvore pertence a dois grupos de irmãos ao mesmo tempo.

- **Cônjuge sem ligação própria à raiz:** quem casou com alguém mais perto da raiz e vem de uma
  família sem caminho para a raiz mais curto do que através desse casamento fica com o cônjuge.
  Em números, os pais dele estão 4 passos mais longe da raiz do que os pais do cônjuge (cônjuge +1,
  casamento +2, pais +1). A família dele (pais e irmãos) não fica com o casal, não se cola a ele e
  não o puxa: fica junto dos seus, e a linha até ele fica mais longa. Ligações por outros casamentos
  igualmente longos não contam.
  - Exemplo: o Zuneide fica com a Saima, por baixo do Roque e da Gina. Os pais dele estão a 7
    passos da raiz e os da Saima a 3. O casamento do tio Issufo Mahomed Issá com a Jasmins dá um
    caminho igualmente longo, por isso não conta. A família Issá (Mahomed Issá, Ibrahimo Mahomed,
    Sheila, Imtiaz) fica à parte e não ocupa lugar entre outras famílias.
  - Contra-exemplo: a Jamila Valy não cede. Os pais dela estão a 4 passos e os do Abdul Gani a 1,
    porque a família dela tem um caminho mais curto, pelo casamento do avô Hafez com a Zuleika.
- **Ilhas** (`islandsOf()`, `layoutTree()`): a família de quem cedeu fica fora da árvore principal,
  com os pais, os irmãos e os descendentes deles. É desenhada à parte, com os pais por cima dos
  filhos, e encaixada inteira no espaço livre ao lado da árvore, sem tapar nada em nenhuma linha.
  Fica do lado e o mais perto possível de quem a liga, medido pela linha do casal até essa pessoa.
  Havendo várias ilhas, são encaixadas uma a uma, começando pela que fica mais perto. Não mexem nas
  famílias de sangue. Exemplo: a família Issá fica encostada à esquerda, do lado do Zuneide e do
  Issufo.
  Só as famílias pequenas (até 9 pessoas) ficam à parte. Uma grande encaixada ao lado da árvore fica um
  bloco afastado de tudo: a família da Rossana e do Abdul Cadre (19 pessoas, ligada pelo filho Momade
  Amin, casado com a Farida Mussa) ficava na ponta direita, com as duas linhas de cima longe do resto.
  Por isso fica dentro da árvore, como as outras (na árvore real, o espaço vazio desceu 27%). Pôr
  também as pequenas dentro da árvore deixava-a pior.
- Nos outros casos, o casal fica na família onde está **mais a meio** dos irmãos, para essa
  família não ser partida. Exemplo: se um cônjuge é o 2.º de 4 irmãos e o outro o 1.º de 5, o
  casal fica com os irmãos do primeiro.
- Se o casal estiver na ponta das duas famílias, fica com a **mais numerosa**. Se forem do mesmo
  tamanho, fica com a família de quem é o centro do bloco (quem tem vários cônjuges).
- Se o casal estiver **na ponta** de uma família, a família do outro cônjuge cola-se desse lado.
  As famílias encadeadas formam um bloco de ordem fixa: «irmãos dele… ele | ela | irmãos dela…».
- O bloco encadeado é posicionado pela família que tem o casal. A família que se colou **cede**:
  segue-a e fica com a linha mais longa até aos pais, em vez de arrastar os irmãos do casal para
  longe dos pais deles.
- Consequência inevitável: se o casal não estiver na ponta, a família do outro cônjuge não pode
  ficar encostada a ele sem partir a primeira.
- **Quem ficou na família do cônjuge** (`away`, em `orderRows()`) não conta para o «meio» do seu
  grupo de irmãos, não é puxado pelos pais e não puxa os pais: os irmãos que ficaram ficam por baixo
  dos pais, e a linha até quem foi para a família do cônjuge fica mais longa. Antes, o «meio» de dois
  irmãos afastados podia ficar certo por baixo dos pais sem nenhum deles lá estar. Exemplo: a Jamila
  Valy está a meio dos irmãos do Abdul Gani, e a irmã Culssum ia parar à ponta oposta da linha, a mais
  de 3000 px dos pais, «em espelho» da Jamila; agora fica por baixo do Valy e da Fátima.

## 5. Ordem das famílias em cada linha

`familyOrder()` (ordem inicial), `orderRows()`

- A ordem inicial percorre a família de cima para baixo, a partir dos antepassados mais antigos,
  pondo cada pessoa junto dos irmãos já colocados.
- Depois, em várias passagens (`orderRows()`):
  - as famílias são ordenadas pela **posição dos pais** na linha de cima;
  - quem não tem pais na árvore (linha de topo, ou casais «de fora») é ordenado pela posição dos
    **filhos**;
  - as cadeias de famílias (regra 4) são ordenadas pelo ponto onde deviam começar para as
    famílias que têm o casal ficarem por baixo dos pais (as famílias coladas não contam).

## 6. Posições

`layoutTree()`, `placeRow()`

- Partindo da ordem de cada linha, várias **passagens alternadas** (de cima para baixo e de baixo
  para cima) puxam:
  - cada grupo de filhos para ficar **centrado por baixo do ponto dos pais**;
  - cada casal para ficar **por cima do centro dos filhos**.
- Em cada passagem, as posições de uma linha são as mais próximas das desejadas que mantêm a ordem
  e o espaço mínimo de 40 px entre blocos (`BLOCK_GAP`). O cálculo é uma regressão isotónica,
  em `placeRow()`.
- A última passagem é de cima para baixo: no fim, os filhos ficam alinhados com os pais.
- **Ajuste final:** o programa experimenta mover cada grupo de famílias para outras posições da
  sua linha e mantém a mudança só se a distância total entre filhos e pais diminuir. Os filhos dos
  vários casamentos da mesma pessoa (meios-irmãos) ficam juntos nestas trocas: separados, o pai (ao
  meio, entre os cônjuges) não ficava por cima de nenhum dos grupos (os filhos do Suleiman Mussa com a
  Meru iam para a ponta, a 2300 px dele). Na árvore real, a distância média dos filhos aos pais desceu
  11%.
- **Pais com todos os filhos casados para fora** (com a família do cônjuge) ficam perto deles: só os
  pais vão ter com os filhos, que continuam com a família do cônjuge. Sem isto nada os prendia ao resto
  da árvore: a Zuleika e o Vali (os dois filhos casaram para fora; o Vali está com a família dela) e os
  pais dela ficavam na ponta, e arrastavam a ilha da Rossana e do Abdul Cadre para longe.
- **Aproximar as famílias:** no fim, o programa fecha os corredores vazios que atravessam todas as
  linhas de cima a baixo. Tudo o que está à direita de um corredor anda para a esquerda, por isso
  ninguém se cruza nem se sobrepõe, e as ligações que atravessam o corredor só encurtam. Entre fechos,
  pais e filhos voltam a alinhar-se. Um ramo que nada puxa, como o do Ismael Ibrahimo, deixa assim de
  ficar solto longe dos irmãos.
- **Filhos em linhas diferentes:** um filho casado com alguém de outra geração fica noutra linha.
  A distância aos pais é medida **linha a linha**. O «meio» entre filhos de linhas diferentes não
  diz se estão perto dos pais (por exemplo, os filhos do Mussa Ibraimo: o Abdul Gani e o Hassam
  estão uma linha abaixo dos irmãos).
- **Peso em relação à raiz:** a raiz são os antepassados mais antigos, as pessoas da linha de
  topo de cada árvore ligada. Cada pessoa tem uma distância de parentesco até eles: cada passo
  pai/filho conta 1 e cada casamento conta 2, porque o sangue pesa mais do que o casamento. O peso
  é `1 + 4 / (1 + distância)`. Quando nem todos os filhos cabem por baixo dos pais, as famílias mais
  perto da raiz ficam mais perto do sítio certo, e as mais afastadas cedem. Exemplo: os filhos do
  Mussa Ibraimo (netos do Ibrahimo Sulemangy, distância 2) pesam mais do que os do Roque
  (distância 4).
- **Quem não tem pais no desenho fica por cima dos filhos:** no fim, quem nada puxa para cima (sem pais
  na árvore, ou só com os «?») vai para cima do meio dos filhos, no espaço livre entre os vizinhos da
  linha, sem mexer em mais ninguém. A última passagem (de cima para baixo) ainda pode empurrar os filhos
  para o lado numa linha cheia, e só os pais podem ir ter com eles: o casal Mahomed Issá e Mariamo Hagi
  Suleman ficava 350 px ao lado dos filhos.
- **Ninguém sozinho na linha, se der** (`layoutTree()`, depois de encaixar as ilhas, e `canShift()`): na
  árvore toda, com as ilhas, quem fica com mais de 300 px vazios dos dois lados, ou na ponta da linha a
  mais de 300 px do vizinho, encosta-se ao vizinho mais perto, de qualquer parte, se continuar perto da
  família: o filho mais perto (dos que ficam com ele) a 3 cartões, no máximo, e sem se afastar mais de
  400 px dos pais (quem não tem nem uns nem outros no desenho anda até 4 cartões). O casal Mahomed Issá e
  Mariamo encosta à Farida Mussa; a Fátima e o Muhammad ao Abdul Cadre e à Rossana (de uma ilha); o
  Ibrahim Hassam e a Katija Kará (de uma ilha, na ponta) ao Abba e à Hawla. Ficam os que estão longe
  demais: os antepassados do topo (o Hagi Aiob e o Ibrahimo Sulemangy, a 1600–1700 px dos filhos se
  encostassem) e os netos sozinhos em baixo (a 1800–2200 px dos pais).
- Cada geração fica a `PERSON_H + ROW_GAP` (76 + 92 px) da seguinte.

## Pais em falta («?»)

`missingParents()`, `layoutPart()`; `MissingNode` em [`nodes.tsx`](../apps/web/src/tree/nodes.tsx)

Um cartão «?» lembra quem falta, na cor do género (azul o pai, rosa a mãe; cinzento quando o outro
progenitor não tem género indicado: «Pai ou mãe»).

- **Casal com um só progenitor** (filhos com pai ou mãe por indicar): o «?» fica no bloco desse
  progenitor, por baixo dele. Com outro cônjuge, o progenitor fica ao meio e cada casamento tem o seu
  ponto do lado direito, como quem tem vários cônjuges. Há um só «?» por pessoa, para todos os filhos
  dela sem o outro progenitor (o Abba Abdula tem cinco filhos assim, cada um na sua união).
- **Irmãos sem pais conhecidos:** um «?» pai e um «?» mãe por cima deles, no espaço livre da linha
  de cima mais perto do meio dos irmãos (numa linha nova, se os irmãos estiverem na linha de topo).
- Os «?» **só entram depois de decidida a ordem** de cada linha e não mudam a ordem: entrando como
  pessoas no cálculo, contavam como casamentos e mudavam a forma dos blocos, e a árvore inteira
  rearrumava-se (a largura subia de 15 600 para 19 900 px). O peso, a geração e as ilhas vêm dos dados.
- Tocar num «?» escolhe-o, como a uma pessoa: as linhas do casal e dos filhos ficam a verde e, em
  baixo, o painel compacto diz de quem falta («Mãe de Omar, Zorah e Aissa · em falta»). Para quem
  pode editar, «Adicionar mãe ›» (como o «Ver detalhes») abre o formulário com o género escolhido;
  com IA, «Descrever a família» do pai ou da mãe conhecido (sem nenhum, do primeiro irmão). O
  formulário não abre logo, para se ver a relação primeiro.
- No formulário, a pessoa indicada fica no lugar do «?» de **todos** os filhos («Mãe de Omar, Zorah e
  Aissa»). Quando os filhos estão em casais diferentes (o Abba Abdula tem cinco, cada um no seu), cada
  um pode ser tirado (por exemplo, se tiver outra mãe); os casais que ficam iguais juntam-se num só
  (`alsoFor` em `applyRelation()` e `mergeDuplicateUnions()`, na API).
- Em «Já está na árvore» (neste e nos outros formulários de adicionar familiar), «Escolher na árvore»
  fecha o formulário, como nos Laços: toca-se na pessoa e o formulário volta com ela, para confirmar
  (um toque ao lado não liga ninguém); «Cancelar» volta ao formulário como estava.
- Não são pessoas: não aparecem na procura, nos Laços nem no livro.

Pessoas que sabemos que existem mas de quem não se lembra o nome ficam registadas com o nome «?»
(«Não sabemos o nome», no formulário): o cartão mostra «Nome desconhecido» e o «?» na cor do género.
Quem não tem género indicado mostra «?» em vez das iniciais.

## 7. Linhas

`assignBusLanes()` (`layout.ts`), `PartnerEdge` e `ChildEdge` (`edges.tsx`)

- **Cônjuge → ponto do casal:** desce a direito e segue na horizontal até ao ponto.
- **Ponto do casal → filhos:** desce até à linha horizontal do casal, segue até cima de cada filho
  e desce até ele.
- **Faixas:** cada casal tem a sua linha horizontal. Quando as linhas de casais diferentes da
  mesma geração se sobrepõem, ficam a alturas diferentes, para não parecerem uma só.
- Os cantos são arredondados (raio 8 px). Um filho quase por baixo do ponto do casal tem linhas
  verticais a direito com um pequeno «S» à altura da linha do casal, em vez de um degrau minúsculo.
- **Destaque:** ao selecionar uma pessoa, as linhas para os pais, os cônjuges e os filhos ficam a
  verde, mais grossas e por cima das outras.

## 8. Estabilidade

`loadGraph()` em [`apps/api/src/graph.ts`](../apps/api/src/graph.ts)

- O servidor envia sempre os dados pela mesma ordem: pessoas e casais por ordem de criação, filhos
  pela posição guardada.
- Como o desenho só depende dessa ordem e das relações, **editar dados de uma pessoa não
  reorganiza a árvore**. Só as alterações de relações mudam o desenho.

## Limitações conhecidas

- Em famílias com muitos casamentos entre ramos, alguns grupos de filhos ficam desviados dos pais
  ou as linhas cruzam-se (prioridade 4 a ceder às regras 2 e 3).
- Quando um casal está na ponta de uma família, a família do outro cônjuge cola-se desse lado
  mesmo que isso a ponha do lado oposto ao da ordem do texto.
- Mudar uma prioridade (por exemplo, aceitar irmãos fora da ordem do texto em troca de filhos mais
  alinhados) é uma decisão de produto. Antes de mudar, convém medir numa árvore real.
- O desenho é **sensível à ordem das linhas de cima**: mudar a ordem de um ou dois blocos no topo
  muda a ordem de todos os descendentes e a pesquisa de trocas cai noutro arranjo, muitas vezes pior
  (pôr o Adamo e o Ismael ao lado da irmã pela ordem subia a largura 12%). Por isso, o que só precisa
  de espaço (os «?», encostar quem nada puxa) acerta-se depois da ordem, sem a mudar.
- A ordem dos irmãos é fixa, e os filhos de cada um podem ficar noutra ordem na linha de baixo (por
  causa dos casamentos entre ramos). O Suleiman Mussa vem antes dos irmãos Ibrahim e Farida, mas os
  filhos dele ficam à direita dos filhos da Farida: o Suleiman não pode passar para cima deles, e fica
  vazio por cima deles. Deixar os irmãos sem data trocar de lugar quando a ordem cruza a dos filhos
  foi testado e piorava a árvore (mais 66% de espaço vazio; só na última passagem, mais 9%), por isso
  não se faz.
- A maior parte do espaço vazio é a forma da árvore: as gerações do meio têm 124 e 134 pessoas e
  as de cima e de baixo 6 a 8. Quem está nessas linhas fica rodeado de vazio, mas por baixo dos pais
  (ou por cima dos filhos). Aproximá-los obrigava a tirá-los de lá.

## Como verificar uma alteração

Ao mexer no desenho, convém medir, numa árvore real ou parecida:

- a distância média e máxima entre o centro de cada grupo de filhos e o ponto dos pais;
- grupos de irmãos com alguém pelo meio que não seja irmão nem cônjuge de um irmão;
- casais separados;
- grupos de irmãos fora da ordem guardada;
- sobreposição de cartões.

Numa família simples, sem casamentos entre ramos (um casal, filhos e netos), os filhos devem ficar
exatamente centrados por baixo dos pais (desvio 0).

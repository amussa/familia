# Família

Árvore genealógica colaborativa: a árvore é o ecrã principal e tudo se faz sobre ela.

- **Frontend** (`apps/web`): React + Vite, React Flow (canvas), layout próprio da árvore, Tailwind
- **API** (`apps/api`): Hono + Drizzle ORM + PostgreSQL, autenticação com Better Auth, fotos com sharp
- **Partilhado** (`packages/shared`): tipos e validação (zod)

## Desenvolvimento

```bash
cp .env.example .env          # e gerar um BETTER_AUTH_SECRET
npm install
npm run dev:db                # Postgres em Docker na porta 5432
npm run db:migrate
npm run dev                   # web em http://localhost:5173, API em :3000
```

Alterar o esquema: editar `apps/api/src/db/schema.ts` → `npm run db:generate` → commit da migração em `apps/api/drizzle/`.
Em produção as migrações correm automaticamente ao arrancar.

## Desenho da árvore

As regras que decidem onde fica cada pessoa e cada linha (gerações, casais, irmãos, filhos por
baixo dos pais e prioridades em caso de conflito) estão em [docs/desenho-da-arvore.md](docs/desenho-da-arvore.md).

## Livro da família

PDF para ler e imprimir com toda a árvore (`apps/api/src/book/`): capítulos por geração, cronologia,
lugares e índice de nomes. `model.ts` organiza os dados, `template.ts` é o modelo [Typst](https://typst.app)
que os pagina e `writer.ts` pede à IA o texto corrido de quem tem notas ou factos (guardado em
`book_texts`, só reescrito quando esses dados mudam). Às 23h30 de Maputo é gerada uma edição nova para
cada árvore com alterações desde a anterior, no máximo uma por dia (`book_editions`, ficheiros em
`UPLOAD_DIR/livros`, guardam-se as últimas 30). Localmente precisa do `typst` (`brew install typst`); a imagem Docker já o inclui.

## Modelo

- `persons` — cada pessoa
- `unions` — casal (ou progenitor único, ou pais desconhecidos); dela descem os filhos
- `union_children` — cada pessoa tem no máximo uma união de origem

As ligações ("adicionar pai/mãe, cônjuge, filho, irmão") são resolvidas no servidor em `apps/api/src/graph.ts`,
que também impede ciclos e terceiros progenitores.

## Produção

Um contentor `app` (API + frontend compilado) e um `db` (Postgres). A app escuta só em `127.0.0.1:18090`;
o nginx do servidor faz de proxy com HTTPS (`deploy/nginx.conf`).

```bash
./deploy/deploy.sh                       # rsync + docker compose up -d --build
```

Na primeira execução o servidor gera `.env` com segredos aleatórios. Backup diário: `deploy/backup.sh` (cron).

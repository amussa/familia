import type {
  ApplyPlanInput,
  AuditEntry,
  DescribePlan,
  Member,
  PersonInput,
  PersonPatch,
  Relation,
  RelationInput,
  TreeGraph,
  TreeSummary,
} from "@familia/shared";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(`/api${url}`, {
    method,
    credentials: "include",
    headers: body && !isForm ? { "Content-Type": "application/json" } : undefined,
    body: isForm ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? "Ocorreu um erro", res.status);
  return data as T;
}

type WithGraph = { graph: TreeGraph };

export const api = {
  trees: () => req<TreeSummary[]>("GET", "/trees"),
  createTree: (name: string) => req<TreeSummary>("POST", "/trees", { name }),
  renameTree: (id: string, name: string) => req("PATCH", `/trees/${id}`, { name }),
  tree: (id: string) => req<TreeGraph>("GET", `/trees/${id}`),

  createPerson: (treeId: string, p: PersonInput) =>
    req<WithGraph & { personId: string }>("POST", `/trees/${treeId}/persons`, p),
  relate: (treeId: string, r: RelationInput) =>
    req<WithGraph & { personId: string }>("POST", `/trees/${treeId}/relations`, r),
  updatePerson: (id: string, p: PersonPatch) => req<WithGraph>("PATCH", `/persons/${id}`, p),
  deletePerson: (id: string) => req<WithGraph>("DELETE", `/persons/${id}`),
  removeRelation: (id: string, otherId: string, relation: Relation) =>
    req<WithGraph>("DELETE", `/persons/${id}/relations/${otherId}?relation=${relation}`),
  changeRelation: (id: string, otherId: string, from: Relation, to: Relation) =>
    req<WithGraph>("POST", `/persons/${id}/relations/${otherId}/change`, { from, to }),
  setRoot: (treeId: string, personId: string) => req<WithGraph>("POST", `/trees/${treeId}/root/${personId}`),
  clearRoot: (treeId: string) => req<WithGraph>("DELETE", `/trees/${treeId}/root`),
  uploadPhoto: (id: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<WithGraph>("POST", `/persons/${id}/photo`, fd);
  },
  deleteFact: (id: string) => req<WithGraph>("DELETE", `/facts/${id}`),
  deletePhoto: (id: string) => req<WithGraph>("DELETE", `/persons/${id}/photo`),

  describe: (treeId: string, personId: string, text: string) =>
    req<DescribePlan>("POST", `/trees/${treeId}/describe`, { personId, text }),
  applyPlan: (treeId: string, body: ApplyPlanInput) =>
    req<WithGraph & { created: number; linked: number; skipped: number; updated: number; facts: number }>(
      "POST",
      `/trees/${treeId}/describe/apply`,
      body,
    ),

  activity: (treeId: string, before?: string) =>
    req<AuditEntry[]>("GET", `/trees/${treeId}/activity?limit=50${before ? `&before=${encodeURIComponent(before)}` : ""}`),
  personHistory: (id: string) => req<AuditEntry[]>("GET", `/persons/${id}/history`),

  members: (treeId: string) => req<Member[]>("GET", `/trees/${treeId}/members`),
  removeMember: (treeId: string, userId: string) => req("DELETE", `/trees/${treeId}/members/${userId}`),
  createInvite: (treeId: string, role: "editor" | "viewer") =>
    req<{ url: string; expiresAt: string }>("POST", `/trees/${treeId}/invites`, { role }),
  invite: (token: string) =>
    req<
      | { alreadyMember: true; treeId: string; treeName: string }
      | { alreadyMember: false; treeName: string; role: string; inviter: string | null }
    >("GET", `/invites/${token}`),
  acceptInvite: (token: string) => req<{ treeId: string }>("POST", `/invites/${token}/accept`),
};

export const photoUrl = (p: { id: string; updatedAt: string }) =>
  `/api/persons/${p.id}/photo?v=${encodeURIComponent(p.updatedAt)}`;

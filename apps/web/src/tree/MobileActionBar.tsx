import { lifeSpan, shortName, type Person, type Relation } from "@familia/shared";
import { ArrowDown, ArrowUp, ChevronRight, Heart, Sparkles, Users, X } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "./nodes";

const actions: { relation: Relation; label: string; icon: ReactNode }[] = [
  { relation: "parent", label: "Pai / mãe", icon: <ArrowUp size={18} /> },
  { relation: "partner", label: "Cônjuge", icon: <Heart size={18} /> },
  { relation: "child", label: "Filho/a", icon: <ArrowDown size={18} /> },
  { relation: "sibling", label: "Irmão/ã", icon: <Users size={18} /> },
];

/**
 * Resumo da pessoa selecionada (nome, "Ver detalhes", "Descrever a família").
 * Telemóvel: barra fixa em baixo. Computador: cartão compacto no canto inferior direito.
 */
export function MobileActionBar({
  person,
  canEdit,
  onAdd,
  onDetails,
  onClose,
  onDescribe,
}: {
  person: Person;
  canEdit: boolean;
  onAdd: (relation: Relation) => void;
  /** descrição por IA; ausente quando não está configurada */
  onDescribe?: () => void;
  onDetails: () => void;
  onClose: () => void;
}) {
  return (
    // telemóvel: barra presa em baixo; computador: cartão flutuante no canto, para sobrar espaço para a árvore
    <div className="absolute inset-x-0 bottom-0 z-20 bg-white rounded-t-3xl border-t border-line shadow-[0_-8px_30px_rgba(0,0,0,0.12)] px-4 pt-2 pb-[max(14px,env(safe-area-inset-bottom))] md:inset-x-auto md:right-4 md:bottom-4 md:w-[360px] md:rounded-3xl md:border md:pt-3 md:pb-4 md:shadow-xl">
      <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line md:hidden" />
      <div className="flex items-center gap-2">
        <button onClick={onDetails} className="flex-1 min-w-0 flex items-center gap-3 text-left py-1 cursor-pointer">
          <Avatar person={person} size={44} />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold truncate">
              {person.firstName} {person.lastName}
            </span>
            <span className="flex items-center gap-1 text-sm text-brand font-medium">
              {lifeSpan(person) && <span className="text-muted font-normal">{lifeSpan(person)} ·</span>}
              Ver detalhes <ChevronRight size={15} />
            </span>
          </span>
        </button>
        <button onClick={onClose} className="h-11 w-11 grid place-items-center rounded-full hover:bg-black/5 text-muted cursor-pointer" aria-label="Fechar">
          <X size={20} />
        </button>
      </div>
      {canEdit && onDescribe && (
        <button
          onClick={onDescribe}
          className="mt-3 w-full h-14 px-4 min-w-0 flex items-center justify-center gap-2 rounded-2xl bg-brand text-white text-base font-semibold shadow-md active:scale-[0.99] transition-transform cursor-pointer"
        >
          <Sparkles size={20} className="shrink-0" /> <span className="truncate">Descrever a família de {shortName(person)}</span>
        </button>
      )}
      {/* botões manuais só quando a descrição por IA não está disponível (continuam em "Ver detalhes") */}
      {canEdit && !onDescribe && (
        <>
          <p className="text-xs font-medium text-muted mt-3 mb-2">Adicionar familiar</p>
          <div className="grid grid-cols-2 gap-2">
            {actions.map((a) => (
              <button
                key={a.relation}
                onClick={() => onAdd(a.relation)}
                className="h-12 flex items-center justify-center gap-2 rounded-2xl bg-brand-soft text-brand font-medium active:bg-brand active:text-white transition-colors cursor-pointer"
              >
                {a.icon}
                {a.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

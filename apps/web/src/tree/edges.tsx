import { BaseEdge, type EdgeProps } from "@xyflow/react";
import { memo } from "react";
import { UNION_SIZE } from "./layout";

/** Cônjuge → ponto da união: desce a direito e segue na horizontal até ao ponto. */
export const PartnerEdge = memo(function PartnerEdge({ id, sourceX, sourceY, targetX, targetY }: EdgeProps) {
  const y = targetY + UNION_SIZE / 2;
  return <BaseEdge id={id} path={`M ${sourceX} ${sourceY} V ${y} H ${targetX}`} />;
});

/** Ponto da união → filho: desce, ramifica na horizontal a meio caminho e desce até ao filho. */
export const ChildEdge = memo(function ChildEdge({ id, sourceX, sourceY, targetX, targetY }: EdgeProps) {
  const mid = targetY - 16;
  return <BaseEdge id={id} path={`M ${sourceX} ${sourceY} V ${mid} H ${targetX} V ${targetY}`} />;
});

export const edgeTypes = { partner: PartnerEdge, child: ChildEdge };

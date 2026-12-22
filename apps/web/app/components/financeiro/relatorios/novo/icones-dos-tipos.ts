import type { ModeloDeRelatorio } from "@plugga/shared";
import { Activity, Banknote, ChartNoAxesCombined, Clock, FolderOpen, Package, Tag, Users, type LucideIcon } from "lucide-react";

/** O ícone de cada tipo de relatório nas janelas e na galeria de modelos (Figma 07G e 07L). */
export const ICONE_DO_TIPO: Readonly<Record<ModeloDeRelatorio, LucideIcon>> = {
  categorias: Tag,
  comparativo: ChartNoAxesCombined,
  fluxo: Activity,
  abertas: Clock,
  fornecedor: Package,
  cliente: Users,
  projeto: FolderOpen,
  impostos: Banknote,
};

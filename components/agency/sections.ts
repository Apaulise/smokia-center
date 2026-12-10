import { CalendarDays, ChartNoAxesCombined, FolderKanban, LayoutDashboard, MessageSquare, Wallet } from "lucide-react";

export const agencySections = [
  { key: "hoy", label: "Hoy", href: "/leads/agencia", icon: LayoutDashboard, route: /^\/leads(?:\/agencia)?$/ },
  { key: "ventas", label: "Ventas", href: "/leads/chats?f=por_responder", icon: MessageSquare, route: /^\/leads\/(?:chats|correo|embudo|agenda|objetivo|conocimiento|lista|generar|equipo)(?:\/|$)|^\/leads\/seguimiento\/?$|^\/leads\/[\da-f-]{36}$/i },
  { key: "entregas", label: "Entregas", href: "/leads/proyectos", icon: FolderKanban, route: /^\/leads\/(?:proyectos|clientes|seguimiento\/tareas)(?:\/|$)/ },
  { key: "finanzas", label: "Finanzas", href: "/facturacion", icon: Wallet, route: /^\/facturacion(?:\/|$)/ },
  { key: "contenido", label: "Contenido", href: "/leads/agencia/contenido", icon: ChartNoAxesCombined, route: /^\/leads\/agencia\/contenido(?:\/|$)|^\/marca(?:\/|$)/ },
] as const;

export const salesLinks = [
  { label: "DMs", href: "/leads/chats?f=por_responder", path: "/leads/chats" },
  { label: "Oportunidades", href: "/leads/embudo", path: "/leads/embudo" },
  { label: "Llamadas", href: "/leads/agenda", path: "/leads/agenda", icon: CalendarDays },
  { label: "Seguimiento", href: "/leads/seguimiento", path: "/leads/seguimiento" },
  { label: "Correo", href: "/leads/correo", path: "/leads/correo" },
];

export const deliveryLinks = [
  { label: "Proyectos", href: "/leads/proyectos", path: "/leads/proyectos" },
  { label: "Tareas", href: "/leads/seguimiento/tareas?vista=tablero", path: "/leads/seguimiento/tareas" },
  { label: "Clientes", href: "/leads/clientes", path: "/leads/clientes" },
];

export const contentLinks = [
  { label: "Contenido", href: "/leads/agencia/contenido", path: "/leads/agencia/contenido" },
  { label: "Planificador", href: "/marca/planificador", path: "/marca/planificador" },
  { label: "Biblioteca", href: "/marca/contenido", path: "/marca/contenido" },
];

export const acquisitionSources = [
  { value: "instagram_organico", label: "Instagram" },
  { value: "referido", label: "Referido" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "correo", label: "Correo" },
  { value: "prospeccion", label: "Prospección" },
  { value: "otro", label: "Otro" },
] as const;

export function acquisitionLabel(source: string | null) {
  return acquisitionSources.find(({ value }) => value === source)?.label ?? source;
}

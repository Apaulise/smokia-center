"use server";

import { listProjectOptions } from "@/lib/crm/projects/queries";
import { getAvailableTaskContexts } from "@/lib/crm/queries";
import { requireUser } from "@/lib/supabase/server";

export async function getProjectTaskOptions() {
  await requireUser();
  const [contexts, projects] = await Promise.all([getAvailableTaskContexts(), listProjectOptions()]);
  return { contexts, projects };
}

import { getCurrentUser } from "@/lib/auth/session";
import { isStudioMember } from "@/lib/studio/context";
import { describeSavedQuery, normalizeSavedQuery, type SavedSearchScope } from "@/lib/studio/saved-search";
import { SaveSearchButton } from "./SaveSearchButton";

/** Renders "Save this search" only for signed-in AUXDROP Studio members. */
export async function SaveSearchSlot({ scope, query }: { scope: SavedSearchScope; query: string }) {
  const user = await getCurrentUser();
  if (!user || !(await isStudioMember(user.id))) return null;
  const q = normalizeSavedQuery(scope, query);
  return <SaveSearchButton key={q} scope={scope} query={q} defaultName={describeSavedQuery(scope, q)} />;
}

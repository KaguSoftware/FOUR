import { redirect } from "next/navigation";
import { getSupabase } from "@/lib/system";
import { NavLink } from "@/app/components/nav-link";
import { Wordmark } from "@/app/components/wordmark";
import { DeleteAccountForm } from "./delete-form";

export const dynamic = "force-dynamic";

/**
 * The one place the web app deletes. Same doctrine as the mobile screen:
 * everywhere else the rule is archive-never-delete, because history is the
 * product — here the data belongs to the user and they are asking for it
 * gone, so it goes, via a definer RPC that can only ever target the caller's
 * own row.
 *
 * Gated on a session but deliberately NOT on `requireStatus`: that gate
 * redirects an un-onboarded account to onboarding, and an account that never
 * finished setup must still be able to leave. This page is also the URL the
 * Play Console asks for as the account-deletion link, so it has to work for
 * anyone who can sign in, not just anyone who finished first-run.
 */
export default async function DeleteAccountPage() {
  const supabase = await getSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return (
    <main className="mx-auto w-full max-w-md px-5 pt-[max(2rem,calc(env(safe-area-inset-top)+0.75rem))] pb-[max(3rem,env(safe-area-inset-bottom))]">
      <header className="mb-8 flex items-baseline justify-between">
        <Wordmark page="delete account" />
        <NavLink href="/settings" className="-mr-2 px-2">
          ← settings
        </NavLink>
      </header>

      <div className="border-line flex items-baseline justify-between border-b py-3">
        <span className="label">account</span>
        <span className="text-ink-dim text-xs">{user.email ?? "—"}</span>
      </div>

      <p className="text-ink mt-6 text-sm leading-relaxed">
        This deletes the account and everything on it.
      </p>
      <p className="text-ink-mute mt-3 text-sm leading-relaxed">
        Every entry, run, outage, note, lever and setting — permanently, from
        the server. There is no undo and nothing is kept.
      </p>

      <DeleteAccountForm />
    </main>
  );
}

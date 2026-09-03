import { requireStatus } from "@/lib/system";
import { signOut } from "@/app/actions";
import { ActivityManager } from "./activity-manager";
import { LeverManager } from "./lever-manager";
import { SlammedToggle } from "./slammed-toggle";
import { TelegramSetup } from "./telegram-setup";
import { BackLink, NavLink } from "@/app/components/nav-link";
import { Wordmark } from "@/app/components/wordmark";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const status = await requireStatus();

  const { state, slammed, user } = status;

  return (
    <main className="mx-auto w-full max-w-md px-5 pt-[max(2rem,calc(env(safe-area-inset-top)+0.75rem))] pb-[max(3rem,env(safe-area-inset-bottom))]">
      <header className="mb-8 flex items-baseline justify-between">
        <Wordmark page="settings" />
        <BackLink />
      </header>

      <section className="border-line mb-6 border-b pb-6">
        <LeverManager levers={status.levers} />
      </section>

      {/* Directly under the levers, because an activity belongs to one. */}
      <section className="border-line border-b py-6">
        <ActivityManager levers={status.levers} activities={status.playbook} />
      </section>

      <section className="border-line border-b py-6">
        <SlammedToggle on={slammed} until={state.slammed_until} />
      </section>

      <Row label="timezone" value={state.timezone} />

      <section className="mb-2">
        <TelegramSetup chatId={state.telegram_chat_id} />
      </section>

      <Row label="account" value={user.email ?? "—"} />

      <form action={signOut} className="mt-8">
        <button
          type="submit"
          className="border-line text-ink-mute hover:text-ink-dim active:text-ink min-h-11 rounded border px-4 text-xs transition-colors"
        >
          sign out
        </button>
      </form>

      <NavLink href="/settings/delete-account" className="mt-4 -ml-2 px-2">
        delete account
      </NavLink>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-line flex items-baseline justify-between border-b py-3">
      <span className="label">{label}</span>
      <span className="text-ink-dim text-xs">{value}</span>
    </div>
  );
}

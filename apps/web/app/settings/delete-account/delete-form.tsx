"use client";

import { useState, useTransition } from "react";
import { deleteAccount } from "@/app/actions";

/**
 * Two gates on purpose, mirroring the mobile screen: type the word, then the
 * browser's own blocking dialog. The typed word is not a password check — the
 * session already proves the account — it is a speed bump that makes "I was
 * just clicking" impossible for the one action that cannot be walked back.
 *
 * `DELETE` rather than the account's email, for the reason recorded on the
 * mobile screen: sign in with Apple or Google and you may never have been
 * shown which address the account carries, and a flow the stores require to
 * exist cannot be one a real user can be shut out of.
 */
const CONFIRM_WORD = "DELETE";

export function DeleteAccountForm() {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Case-sensitive on purpose — matching `delete` too would soften the gate.
  const armed = typed.trim() === CONFIRM_WORD;

  function confirm() {
    if (!armed || pending) return;
    const sure = window.confirm(
      "Delete this account?\n\nEvery entry, run, outage, note and setting goes with it. There is no undo and nothing is kept.",
    );
    if (!sure) return;

    start(async () => {
      setError(null);
      const r = await deleteAccount(typed.trim());
      if (!r.ok) return setError(r.error);
      // The row is gone and the session with it. A hard navigation, not a
      // router push, so every cached screen of the dead account goes too.
      window.location.replace("/login");
    });
  }

  return (
    <div className="mt-8">
      <label className="label mb-3 block" htmlFor="confirm">
        type {CONFIRM_WORD} to confirm
      </label>
      <input
        id="confirm"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder={CONFIRM_WORD}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="bg-surface border-line focus:border-line-hi text-ink placeholder:text-ink-mute min-h-11 w-full rounded border px-3 text-sm outline-none transition-colors"
      />

      {error && (
        <p role="alert" className="text-down mt-3 text-xs">
          {error}
        </p>
      )}

      <button
        onClick={confirm}
        disabled={!armed || pending}
        className="border-down-dim text-down hover:bg-down-dim/20 active:bg-down-dim/40 mt-4 min-h-11 w-full rounded border px-4 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "deleting…" : "delete account forever"}
      </button>
    </div>
  );
}

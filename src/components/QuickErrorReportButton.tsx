"use client";

import React, { useState } from "react";
import { createQuickErrorReport } from "@/actions/meldungen";
import { useToast } from "./Toast";
import { AlertTriangle, Bug, Send, X, CheckCircle2 } from "lucide-react";

interface QuickErrorReportButtonProps {
  bereich: "MONTEUR" | "OFFICE" | "ADMIN";
  punkt: string;
  kontextDetails?: string;
  absenderName?: string;
  variant?: "pill" | "compact" | "icon";
  label?: string;
  className?: string;
}

export function QuickErrorReportButton({
  bereich,
  punkt,
  kontextDetails,
  absenderName,
  variant = "compact",
  label = "Fehler melden",
  className = "",
}: QuickErrorReportButtonProps) {
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [nachricht, setNachricht] = useState("");
  const [prioritaet, setPrioritaet] = useState<"NORMAL" | "WICHTIG" | "DRINGEND">("WICHTIG");
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentSuccess, setSentSuccess] = useState(false);

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    setNachricht("");
    setPrioritaet("WICHTIG");
    setErrorMsg(null);
    setSentSuccess(false);
    setIsOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setErrorMsg(null);

    if (!nachricht.trim()) {
      setErrorMsg("Bitte schreibe eine kurze Nachricht, was genau nicht stimmt.");
      return;
    }

    setIsSending(true);
    try {
      const res = await createQuickErrorReport({
        punkt,
        nachricht: nachricht.trim(),
        bereich,
        absenderName,
        prioritaet,
        kontextDetails,
      });

      if (res.success) {
        setSentSuccess(true);
        toast(`Fehlermeldung für "${punkt}" an Admin gesendet & im Log eingetragen.`);
        setTimeout(() => {
          setIsOpen(false);
          setSentSuccess(false);
        }, 900);
      } else {
        setErrorMsg(res.error || "Fehlermeldung konnte nicht gesendet werden.");
      }
    } catch {
      setErrorMsg("Netzwerkfehler beim Senden der Fehlermeldung.");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <>
      {variant === "icon" ? (
        <button
          type="button"
          onClick={handleOpen}
          className={`p-1.5 rounded-lg text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer shrink-0 ${className}`}
          title={`Fehler melden (${punkt})`}
        >
          <Bug className="w-3.5 h-3.5" />
        </button>
      ) : variant === "pill" ? (
        <button
          type="button"
          onClick={handleOpen}
          className={`px-2.5 py-1.5 rounded-xl text-xs font-bold bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/80 transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 shadow-2xs ${className}`}
          title={`Fehler bei "${punkt}" an Admin melden`}
        >
          <Bug className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
          <span>{label}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleOpen}
          className={`px-2 py-1 rounded-lg text-[11px] font-semibold bg-red-50/80 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950 text-red-700 dark:text-red-300 border border-red-200/80 dark:border-red-900/70 transition-colors flex items-center gap-1 cursor-pointer shrink-0 ${className}`}
          title={`Fehler bei "${punkt}" an Admin melden`}
        >
          <Bug className="w-3 h-3 text-red-500 shrink-0" />
          <span>{label}</span>
        </button>
      )}

      {isOpen && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={(e) => {
            e.stopPropagation();
            if (!isSending) setIsOpen(false);
          }}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden text-left"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-red-50/70 dark:bg-red-950/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Bug className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                    Fehler an Admin melden
                  </h3>
                  <p className="text-[11px] text-zinc-500 truncate">
                    Stelle: <strong className="text-red-700 dark:text-red-300">{punkt}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {sentSuccess ? (
              <div className="p-8 text-center space-y-2">
                <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <p className="font-bold text-sm text-zinc-900 dark:text-zinc-100">
                  Fehlermeldung gesendet!
                </p>
                <p className="text-xs text-zinc-500">
                  Wurde an den Admin übermittelt und im Log protokolliert.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="p-5 space-y-4">
                {errorMsg && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-medium flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Kurze Nachricht zum Fehler *
                  </label>
                  <textarea
                    rows={3}
                    autoFocus
                    required
                    value={nachricht}
                    onChange={(e) => setNachricht(e.target.value)}
                    placeholder="Was genau stimmt nicht, welcher Wert war falsch oder was ist passiert?"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-red-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Dringlichkeit
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "NORMAL", label: "Normal" },
                        { id: "WICHTIG", label: "Wichtig" },
                        { id: "DRINGEND", label: "Dringend" },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPrioritaet(p.id)}
                        className={`py-1.5 px-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          prioritaet === p.id
                            ? p.id === "DRINGEND"
                              ? "bg-red-600 text-white border-red-600"
                              : p.id === "WICHTIG"
                              ? "bg-amber-500 text-white border-amber-500"
                              : "bg-zinc-800 text-white border-zinc-800 dark:bg-zinc-200 dark:text-zinc-900"
                            : "bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {kontextDetails && (
                  <div className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-[11px] text-zinc-500 font-mono whitespace-pre-wrap max-h-24 overflow-y-auto">
                    <span className="font-sans font-bold text-zinc-600 dark:text-zinc-300 block mb-0.5">
                      Wird automatisch mitgesendet:
                    </span>
                    {kontextDetails}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    disabled={isSending}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={isSending || !nachricht.trim()}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isSending ? "Sendet..." : "An Admin senden"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}

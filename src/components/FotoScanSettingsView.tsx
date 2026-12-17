"use client";

import React, { useEffect, useState } from "react";
import {
  getFotoScanConfigStatus,
  saveFotoScanAdminConfig,
  testGeminiConnection,
  type FotoScanConfigStatus,
  type TestFotoScanConnectionResult,
} from "@/actions/foto-abbuchung";
import { useToast } from "./Toast";
import {
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Save,
  PlugZap,
  RefreshCw,
  Clock,
  KeyRound,
  Eye,
  EyeOff,
  Trash2,
} from "lucide-react";

interface FotoScanSettingsViewProps {
  onConfigChanged?: () => void;
}

export function FotoScanSettingsView({ onConfigChanged }: FotoScanSettingsViewProps) {
  const { toast } = useToast();

  const [config, setConfig] = useState<FotoScanConfigStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState("gemini-3.5-flash-lite");

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [geminiTest, setGeminiTest] = useState<TestFotoScanConnectionResult | null>(null);

  useEffect(() => {
    let active = true;
    getFotoScanConfigStatus()
      .then((status) => {
        if (!active) return;
        setConfig(status);
        setGeminiModel(status.geminiModel);
      })
      .catch(() => {
        if (active) {
          toast("Foto-Scan-Konfiguration konnte nicht geladen werden.", "error");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [toast]);

  const handleSave = async (clearGeminiApiKey = false) => {
    setIsSaving(true);
    try {
      const res = await saveFotoScanAdminConfig({
        geminiApiKey: clearGeminiApiKey ? undefined : geminiApiKeyInput.trim() || undefined,
        clearGeminiApiKey,
        geminiModel,
      });
      if (!res.success || !res.config) {
        toast(res.error || "Speichern fehlgeschlagen.", "error");
        return;
      }
      setConfig(res.config);
      setGeminiModel(res.config.geminiModel);
      setGeminiApiKeyInput("");
      setShowApiKey(false);
      toast(
        clearGeminiApiKey
          ? "Gespeicherter Gemini API-Key wurde entfernt."
          : "Gemini-Einstellung gespeichert – sofort ohne Server-Neustart für Monteur & Office aktiv!"
      );
      onConfigChanged?.();
    } catch {
      toast("Unerwarteter Fehler beim Speichern.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    setIsTesting(true);
    try {
      const res = await testGeminiConnection({
        geminiApiKey: geminiApiKeyInput.trim() || undefined,
        geminiModel,
      });
      setGeminiTest(res);
      if (res.success) {
        toast(res.message);
      } else {
        toast(res.message, "error");
      }
    } catch {
      const fallback: TestFotoScanConnectionResult = {
        success: false,
        message: "Verbindungstest fehlgeschlagen.",
      };
      setGeminiTest(fallback);
      toast(fallback.message, "error");
    } finally {
      setIsTesting(false);
    }
  };

  const formatTimestamp = (iso: string | null) => {
    if (!iso) return null;
    try {
      return new Date(iso).toLocaleString("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  };

  const hasUnsavedChanges =
    Boolean(geminiApiKeyInput.trim()) ||
    (config !== null && geminiModel.trim() !== config.geminiModel);

  if (isLoading) {
    return (
      <div className="p-12 text-center text-zinc-500 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-violet-600" />
        <p className="text-sm font-medium">Lade Foto-Scan KI-Einstellungen…</p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm shadow-indigo-500/20 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
                Foto-Abbuchung · Google Gemini Vision
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Trage hier zentral API-Key und Modell für <strong>Monteur</strong> und{" "}
                <strong>Office</strong> ein – Änderungen greifen sofort ohne{" "}
                <code className="font-mono">.env</code> und ohne Server-Neustart.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {config?.configured ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Gemini bereit ({config.geminiModel})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                <AlertTriangle className="w-3.5 h-3.5" />
                API-Key fehlt
              </span>
            )}
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <span>
            Datenschutz: Fotos werden im Browser <strong>vorab auf die Materialtabelle zugeschnitten</strong>,
            Kundendaten abgeschnitten und <strong>niemals gespeichert</strong>. Der API-Key liegt geschützt auf
            dem Raspberry Pi (Rechte <code className="font-mono">0600</code>, nicht im Git) und wird niemals im
            Klartext an den Browser zurückgegeben.
          </span>
        </div>

        {config?.updatedAt && (
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            <Clock className="w-3.5 h-3.5" />
            <span>
              Zuletzt gespeichert am {formatTimestamp(config.updatedAt)}
              {config.updatedBy ? ` von ${config.updatedBy}` : ""}
            </span>
          </div>
        )}
      </div>

      {/* Gemini Konfiguration */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            Zugangsdaten &amp; Modell
          </h3>
          <button
            type="button"
            onClick={handleTest}
            disabled={isTesting}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isTesting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <PlugZap className="w-3.5 h-3.5" />
            )}
            Verbindung testen
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
              Gemini API-Key
            </label>
            {config?.geminiKeySource === "admin" && (
              <button
                type="button"
                onClick={() => handleSave(true)}
                disabled={isSaving}
                className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                title="Im Admin gespeicherten API-Key löschen"
              >
                <Trash2 className="w-3 h-3" />
                Gespeicherten Key entfernen
              </button>
            )}
          </div>

          <div className="relative">
            <input
              type={showApiKey ? "text" : "password"}
              value={geminiApiKeyInput}
              onChange={(e) => setGeminiApiKeyInput(e.target.value)}
              autoComplete="off"
              placeholder={
                config?.hasGeminiApiKey
                  ? `Hinterlegt (${config.geminiKeyMasked}) – leer lassen zum Behalten`
                  : "AIza... aus Google AI Studio hier einfügen"
              }
              className="w-full pr-10 px-3 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={() => setShowApiKey((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              aria-label={showApiKey ? "Key verbergen" : "Key anzeigen"}
            >
              {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          <p className="text-[11px] text-zinc-500">
            {config?.hasGeminiApiKey ? (
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                Aktiv: {config.geminiKeyMasked} (
                {config.geminiKeySource === "admin" ? "im Admin gespeichert" : "aus .env"})
              </span>
            ) : (
              <span>
                API-Key in Google AI Studio erstellen, oben einfügen und unten auf „Einstellung speichern“ klicken.
              </span>
            )}
          </p>
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
            Gemini Modell
          </label>
          <input
            type="text"
            value={geminiModel}
            onChange={(e) => setGeminiModel(e.target.value)}
            placeholder="gemini-3.5-flash-lite"
            className="w-full px-3 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <p className="text-[11px] text-zinc-500">
            Empfohlen: <code className="font-mono">gemini-3.5-flash-lite</code> (schnell, genau bei Handschrift,
            sehr günstig).
          </p>
        </div>

        {geminiTest && (
          <div
            className={`rounded-xl p-3 text-xs space-y-2 border ${
              geminiTest.success
                ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
            }`}
          >
            <div className="flex items-start gap-2">
              {geminiTest.success ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              )}
              <span>{geminiTest.message}</span>
            </div>

            {geminiTest.availableModels && geminiTest.availableModels.length > 0 && (
              <div className="pt-1.5 border-t border-black/10 dark:border-white/10">
                <div className="text-[11px] font-semibold mb-1.5">
                  Für deinen API-Key verfügbare Gemini-Modelle (zum Übernehmen klicken):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {geminiTest.availableModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setGeminiModel(m)}
                      className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 font-mono text-[11px] hover:border-indigo-500 cursor-pointer"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Speichern-Leiste */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-zinc-600 dark:text-zinc-400 flex flex-wrap items-center gap-2">
          <span>
            Modell: <span className="font-bold font-mono text-zinc-900 dark:text-zinc-100">{geminiModel}</span>
          </span>
          {hasUnsavedChanges && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
              Ungespeicherte Änderungen
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => handleSave(false)}
          disabled={isSaving}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 active:bg-violet-800 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {isSaving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Wird gespeichert…</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Einstellung speichern</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import {
  getFotoScanConfigStatus,
  saveFotoScanAdminConfig,
  testFotoScanProviderConnection,
  type FotoScanConfigStatus,
  type FotoScanProvider,
  type FotoScanProviderSetting,
  type TestFotoScanConnectionResult,
} from "@/actions/foto-abbuchung";
import { useToast } from "./Toast";
import {
  Sparkles,
  Server,
  SlidersHorizontal,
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
  ScanText,
} from "lucide-react";

interface FotoScanSettingsViewProps {
  onConfigChanged?: () => void;
}

export function FotoScanSettingsView({ onConfigChanged }: FotoScanSettingsViewProps) {
  const { toast } = useToast();

  const [config, setConfig] = useState<FotoScanConfigStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [providerSetting, setProviderSetting] = useState<FotoScanProviderSetting>("auto");
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState("gemini-3.5-flash-lite");
  const [localOcrLang, setLocalOcrLang] = useState("deu");
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState("http://127.0.0.1:11434");
  const [ollamaModel, setOllamaModel] = useState("qwen2.5vl:3b");

  const [isSaving, setIsSaving] = useState(false);
  const [testingProvider, setTestingProvider] = useState<FotoScanProvider | null>(null);
  const [geminiTest, setGeminiTest] = useState<TestFotoScanConnectionResult | null>(null);
  const [localOcrTest, setLocalOcrTest] = useState<TestFotoScanConnectionResult | null>(null);
  const [ollamaTest, setOllamaTest] = useState<TestFotoScanConnectionResult | null>(null);

  useEffect(() => {
    let active = true;
    getFotoScanConfigStatus()
      .then((status) => {
        if (!active) return;
        setConfig(status);
        setProviderSetting(status.providerSetting);
        setGeminiModel(status.geminiModel);
        setLocalOcrLang(status.localOcrLang);
        setOllamaBaseUrl(status.ollamaBaseUrl);
        setOllamaModel(status.ollamaModel);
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
        providerSetting,
        geminiApiKey: clearGeminiApiKey ? undefined : geminiApiKeyInput.trim() || undefined,
        clearGeminiApiKey,
        geminiModel,
        localOcrLang,
        ollamaBaseUrl,
        ollamaModel,
      });
      if (!res.success || !res.config) {
        toast(res.error || "Speichern fehlgeschlagen.", "error");
        return;
      }
      setConfig(res.config);
      setProviderSetting(res.config.providerSetting);
      setGeminiModel(res.config.geminiModel);
      setLocalOcrLang(res.config.localOcrLang);
      setOllamaBaseUrl(res.config.ollamaBaseUrl);
      setOllamaModel(res.config.ollamaModel);
      setGeminiApiKeyInput("");
      setShowApiKey(false);
      toast(
        clearGeminiApiKey
          ? "Gespeicherter Gemini API-Key wurde entfernt."
          : "Einstellung gespeichert – ab sofort ohne Server-Neustart für alle Bereiche aktiv!"
      );
      onConfigChanged?.();
    } catch {
      toast("Unerwarteter Fehler beim Speichern.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async (provider: FotoScanProvider) => {
    setTestingProvider(provider);
    try {
      const res = await testFotoScanProviderConnection(provider, {
        geminiApiKey: geminiApiKeyInput.trim() || undefined,
        geminiModel,
        localOcrLang,
        ollamaBaseUrl,
        ollamaModel,
      });
      if (provider === "gemini") {
        setGeminiTest(res);
      } else if (provider === "local-ocr") {
        setLocalOcrTest(res);
      } else {
        setOllamaTest(res);
      }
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
      if (provider === "gemini") setGeminiTest(fallback);
      else if (provider === "local-ocr") setLocalOcrTest(fallback);
      else setOllamaTest(fallback);
      toast(fallback.message, "error");
    } finally {
      setTestingProvider(null);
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
    (config !== null &&
      (providerSetting !== config.providerSetting ||
        geminiModel.trim() !== config.geminiModel ||
        localOcrLang.trim() !== config.localOcrLang ||
        ollamaBaseUrl.trim().replace(/\/+$/, "") !== config.ollamaBaseUrl ||
        ollamaModel.trim() !== config.ollamaModel));

  if (isLoading) {
    return (
      <div className="p-12 text-center text-zinc-500 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-violet-600" />
        <p className="text-sm font-medium">Lade Foto-Scan KI-Einstellungen…</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-violet-600 text-white flex items-center justify-center shadow-sm shadow-violet-500/20 shrink-0">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
                Foto-Abbuchung · Erkennung steuern (Lokal-OCR / Gemini / Ollama)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Alles direkt hier einstellbar – Änderungen werden sofort für <strong>Monteur</strong> und{" "}
                <strong>Office</strong> übernommen, ohne <code className="font-mono">.env</code> bearbeiten
                oder den Server neu starten zu müssen.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {config?.activeProvider === "local-ocr" ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                <ScanText className="w-3.5 h-3.5" />
                Aktiv: Lokal-OCR (Pi 5)
              </span>
            ) : config?.activeProvider === "gemini" ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                <Sparkles className="w-3.5 h-3.5" />
                Aktiv: Google Gemini
              </span>
            ) : config?.activeProvider === "ollama" ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <Server className="w-3.5 h-3.5" />
                Aktiv: Ollama
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                <AlertTriangle className="w-3.5 h-3.5" />
                Noch nicht einsatzbereit
              </span>
            )}
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <span>
            Bei allen Optionen werden Fotos im Browser <strong>vorab auf die Materialtabelle zugeschnitten</strong>,
            Kundendaten abgeschnitten und <strong>niemals Bilder gespeichert</strong> (auch Lokal-OCR arbeitet rein
            im Arbeitsspeicher über <code className="font-mono">stdin → stdout</code> ohne temporäre Dateien).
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

      {/* Provider-Auswahlkarten (4 Optionen) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Option 1: Lokal-OCR direkt auf Pi 5 */}
        <button
          type="button"
          onClick={() => setProviderSetting("local-ocr")}
          className={`text-left rounded-2xl border-2 p-4 transition-all cursor-pointer space-y-2 ${
            providerSetting === "local-ocr"
              ? "border-sky-600 bg-sky-50/60 dark:bg-sky-950/35 shadow-sm"
              : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-sky-300 dark:hover:border-sky-700"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center">
              <ScanText className="w-4 h-4" />
            </div>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                config?.hasLocalOcr
                  ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"
              }`}
            >
              {config?.hasLocalOcr ? "Installiert" : "apt install nötig"}
            </span>
          </div>
          <div>
            <div className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
              Lokal-OCR (Pi 5)
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              100 % offline &amp; blitzschnell (1–2 Sek.) direkt auf dem Pi 5 via Tesseract. Ideal für Druck- &amp; Blockschrift.
            </p>
          </div>
        </button>

        {/* Option 2: Google Gemini Vision */}
        <button
          type="button"
          onClick={() => setProviderSetting("gemini")}
          className={`text-left rounded-2xl border-2 p-4 transition-all cursor-pointer space-y-2 ${
            providerSetting === "gemini"
              ? "border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/35 shadow-sm"
              : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-indigo-300 dark:hover:border-indigo-700"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                config?.hasGeminiApiKey || geminiApiKeyInput.trim()
                  ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"
              }`}
            >
              {config?.hasGeminiApiKey
                ? "API-Key aktiv"
                : geminiApiKeyInput.trim()
                ? "Neuer Key bereit"
                : "API-Key eintragen"}
            </span>
          </div>
          <div>
            <div className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
              Google Gemini Vision
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Beste Handschrift-Erkennung in 1–3 Sek., keine Last auf dem Pi 5. Nur zugeschnittene Tabelle.
            </p>
          </div>
        </button>

        {/* Option 3: Lokales Ollama */}
        <button
          type="button"
          onClick={() => setProviderSetting("ollama")}
          className={`text-left rounded-2xl border-2 p-4 transition-all cursor-pointer space-y-2 ${
            providerSetting === "ollama"
              ? "border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/35 shadow-sm"
              : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-emerald-300 dark:hover:border-emerald-700"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <Server className="w-4 h-4" />
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
              LAN / PC-GPU
            </span>
          </div>
          <div>
            <div className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
              Ollama (Vision-KI)
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              100 % lokal über Ollama (empfohlen auf einem schnellen PC im LAN statt Pi-5-CPU).
            </p>
          </div>
        </button>

        {/* Option 4: Automatisch */}
        <button
          type="button"
          onClick={() => setProviderSetting("auto")}
          className={`text-left rounded-2xl border-2 p-4 transition-all cursor-pointer space-y-2 ${
            providerSetting === "auto"
              ? "border-violet-600 bg-violet-50/60 dark:bg-violet-950/35 shadow-sm"
              : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-violet-300 dark:hover:border-violet-700"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-9 h-9 rounded-xl bg-violet-600 text-white flex items-center justify-center">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
              Fallback
            </span>
          </div>
          <div>
            <div className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
              Automatisch
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Nutzt Gemini (wenn API-Key vorhanden), sonst Lokal-OCR (Pi 5), sonst Ollama.
            </p>
          </div>
        </button>
      </div>

      {/* Detail-Konfiguration & Live-Verbindungstests (3 Karten) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Karte 1: Lokal-OCR (Tesseract auf Pi 5) */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <ScanText className="w-4 h-4 text-sky-600" />
              Lokal-OCR (Pi 5)
            </h3>
            <button
              type="button"
              onClick={() => handleTest("local-ocr")}
              disabled={testingProvider !== null}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testingProvider === "local-ocr" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlugZap className="w-3.5 h-3.5" />
              )}
              Prüfen
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
              OCR-Sprachpaket
            </label>
            <select
              value={localOcrLang}
              onChange={(e) => setLocalOcrLang(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="deu">deu (Deutsch – empfohlen)</option>
              <option value="deu+eng">deu+eng (Deutsch + Englisch)</option>
              <option value="eng">eng (Englisch)</option>
            </select>
            <p className="text-[11px] text-zinc-500">
              Einmalige Installation auf dem Pi 5:
              <br />
              <code className="font-mono text-[10px] bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded inline-block mt-1">
                sudo apt install -y tesseract-ocr tesseract-ocr-deu
              </code>
            </p>
            <p className="text-[11px] text-zinc-500">
              Hinweis: Sehr schnell (~1 Sek.) bei gedruckten Zetteln &amp; Blockschrift; bei verbundener Schreibschrift
              ergeben sich ggf. Entwürfe zum Nachkorrigieren.
            </p>
          </div>

          {localOcrTest && (
            <div
              className={`rounded-xl p-2.5 text-xs space-y-1.5 border ${
                localOcrTest.success
                  ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
              }`}
            >
              <div className="flex items-start gap-2">
                {localOcrTest.success ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                )}
                <span>{localOcrTest.message}</span>
              </div>
              {localOcrTest.installedModels && localOcrTest.installedModels.length > 0 && (
                <div className="text-[11px] opacity-85 pt-1 border-t border-black/10 dark:border-white/10">
                  Installierte Sprachen: <span className="font-mono">{localOcrTest.installedModels.join(", ")}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Karte 2: Google Gemini */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              Google Gemini
            </h3>
            <button
              type="button"
              onClick={() => handleTest("gemini")}
              disabled={testingProvider !== null}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testingProvider === "gemini" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlugZap className="w-3.5 h-3.5" />
              )}
              Testen
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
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
                  Entfernen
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
                    ? `Aktiv (${config.geminiKeyMasked}) – leer = behalten`
                    : "AIza... hier einfügen"
                }
                className="w-full pr-10 px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                <span>Key oben einfügen &amp; unten speichern.</span>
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
              className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {geminiTest && (
            <div
              className={`rounded-xl p-2.5 text-xs space-y-2 border ${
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

              {geminiTest.installedModels && geminiTest.installedModels.length > 0 && (
                <div className="pt-1 border-t border-black/10 dark:border-white/10">
                  <div className="text-[11px] font-semibold mb-1">Verfügbare Modelle (klicken):</div>
                  <div className="flex flex-wrap gap-1.5">
                    {geminiTest.installedModels.map((m) => (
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

        {/* Karte 3: Ollama */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-600" />
              Ollama (LAN / Pi)
            </h3>
            <button
              type="button"
              onClick={() => handleTest("ollama")}
              disabled={testingProvider !== null}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testingProvider === "ollama" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlugZap className="w-3.5 h-3.5" />
              )}
              Testen
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Ollama Server-URL
              </label>
              <input
                type="text"
                value={ollamaBaseUrl}
                onChange={(e) => setOllamaBaseUrl(e.target.value)}
                placeholder="http://127.0.0.1:11434"
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Ollama Vision-Modell
              </label>
              <input
                type="text"
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                placeholder="qwen2.5vl:3b"
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {ollamaTest && (
            <div
              className={`rounded-xl p-2.5 text-xs space-y-2 border ${
                ollamaTest.success
                  ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
              }`}
            >
              <div className="flex items-start gap-2">
                {ollamaTest.success ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                )}
                <span>{ollamaTest.message}</span>
              </div>

              {ollamaTest.installedModels && ollamaTest.installedModels.length > 0 && (
                <div className="pt-1 border-t border-black/10 dark:border-white/10">
                  <div className="text-[11px] font-semibold mb-1">Installierte Modelle (klicken):</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ollamaTest.installedModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setOllamaModel(m)}
                        className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 font-mono text-[11px] hover:border-emerald-500 cursor-pointer"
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
      </div>

      {/* Speichern-Leiste */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-zinc-600 dark:text-zinc-400 flex flex-wrap items-center gap-2">
          <span>
            Ausgewählt:{" "}
            <span className="font-bold text-zinc-900 dark:text-zinc-100">
              {providerSetting === "local-ocr"
                ? `Lokal-OCR Tesseract auf Pi 5 (${localOcrLang})`
                : providerSetting === "gemini"
                ? `Google Gemini (${geminiModel})`
                : providerSetting === "ollama"
                ? `Lokales Ollama (${ollamaModel})`
                : "Automatisch (Gemini → Lokal-OCR → Ollama)"}
            </span>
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

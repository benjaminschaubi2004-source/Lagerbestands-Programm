"use client";

import React, { useEffect, useState } from "react";
import {
  BackupStatusInfo,
  disableBackupSyncWithMasterKey,
  enableBackupSync,
  getBackupStatus,
  triggerManualBackupSync,
} from "@/actions/backup";
import { useToast } from "./Toast";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";

interface AdminBackupOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  onStatusChanged?: (status: BackupStatusInfo) => void;
}

const TABLE_LABELS: Record<string, string> = {
  Material: "Materialien",
  MaterialVariante: "Varianten",
  Groesse: "Größen",
  Buchung: "Buchungen",
  User: "Benutzer",
  Auto: "Fuhrpark",
  WebLink: "Weblinks",
  Meldung: "Meldungen",
  MonteurNotiz: "Notizen & Fotos",
  ActivityLog: "Audit-Logs",
};

function formatDateTime(iso: string | null): string {
  if (!iso) return "Noch nie";
  try {
    return new Intl.DateTimeFormat("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AdminBackupOverlay({
  isOpen,
  onClose,
  onStatusChanged,
}: AdminBackupOverlayProps) {
  const { toast } = useToast();
  const [status, setStatus] = useState<BackupStatusInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [isToggling, setIsToggling] = useState(false);

  // 2-stufiges Sicherheits-Overlay zum Ausschalten:
  // "none" -> normal | "warning" -> Schritt 1: Warnmeldung | "masterkey" -> Schritt 2: Master-Schlüssel
  const [disableStep, setDisableStep] = useState<"none" | "warning" | "masterkey">("none");
  const [masterKeyInput, setMasterKeyInput] = useState("");
  const [showMasterKey, setShowMasterKey] = useState(false);
  const [masterKeyError, setMasterKeyError] = useState<string | null>(null);

  const loadStatus = async () => {
    setIsLoading(true);
    try {
      const res = await getBackupStatus();
      if (res.success && res.status) {
        setStatus(res.status);
        onStatusChanged?.(res.status);
      } else if (res.error) {
        toast(res.error, "error");
      }
    } catch {
      toast("Backup-Status konnte nicht abgerufen werden.", "error");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setDisableStep("none");
      setMasterKeyInput("");
      setMasterKeyError(null);
      setShowMasterKey(false);
      loadStatus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleManualSync = async () => {
    setIsSyncingNow(true);
    try {
      const res = await triggerManualBackupSync();
      if (res.status) {
        setStatus(res.status);
        onStatusChanged?.(res.status);
      }
      if (res.success) {
        toast("Komplette Datenbank erfolgreich ins 2. Supabase-Projekt gespiegelt!");
      } else {
        toast(res.error || "Synchronisation fehlgeschlagen.", "error");
      }
    } catch {
      toast("Netzwerkfehler beim Synchronisieren.", "error");
    } finally {
      setIsSyncingNow(false);
    }
  };

  const handleEnableBackup = async () => {
    setIsToggling(true);
    try {
      const res = await enableBackupSync();
      if (res.status) {
        setStatus(res.status);
        onStatusChanged?.(res.status);
      }
      if (res.success) {
        toast("Live-Backup wurde wieder AKTIVIERT und synchronisiert!");
      } else {
        toast(res.error || "Konnte Backup nicht aktivieren.", "error");
      }
    } catch {
      toast("Netzwerkfehler beim Aktivieren.", "error");
    } finally {
      setIsToggling(false);
    }
  };

  const handleConfirmDisableWithMasterKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setMasterKeyError(null);

    if (!masterKeyInput.trim()) {
      setMasterKeyError("Bitte gib den Master-Schlüssel ein.");
      return;
    }

    setIsToggling(true);
    try {
      const res = await disableBackupSyncWithMasterKey(masterKeyInput);
      if (res.success && res.status) {
        setStatus(res.status);
        onStatusChanged?.(res.status);
        setDisableStep("none");
        setMasterKeyInput("");
        toast("Supabase Live-Backup wurde mit Master-Schlüssel deaktiviert.");
      } else {
        setMasterKeyError(
          res.error || "Falscher Master-Schlüssel! Live-Backup bleibt aktiv."
        );
      }
    } catch {
      setMasterKeyError("Netzwerkfehler bei der Überprüfung.");
    } finally {
      setIsToggling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9990] flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/90 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-md ${
                !status?.configured
                  ? "bg-zinc-600"
                  : status.enabled
                  ? "bg-emerald-600 shadow-emerald-600/20"
                  : "bg-red-600 shadow-red-600/20"
              }`}
            >
              {status?.enabled ? <Cloud className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
                Supabase Live-Backup (2. Projekt)
              </h2>
              <p className="text-xs text-zinc-500">
                Automatische Echtzeit-Spiegelung jeder Änderung in ein zweites Supabase-Projekt
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={loadStatus}
              disabled={isLoading}
              className="p-2 rounded-xl text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition cursor-pointer"
              title="Status aktualisieren"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin text-indigo-600" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition cursor-pointer"
              title="Schließen"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5">
          {isLoading && !status ? (
            <div className="py-12 text-center text-zinc-500">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-600" />
              <p className="text-sm">Prüfe Verbindung & Backup-Status...</p>
            </div>
          ) : status ? (
            <>
              {/* Status-Banner */}
              <div
                className={`p-4 rounded-2xl border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  status.sameAsPrimary
                    ? "bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800"
                    : !status.configured
                    ? "bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800"
                    : status.enabled
                    ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800"
                    : "bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800"
                }`}
              >
                <div className="flex items-start gap-3">
                  {status.sameAsPrimary || !status.enabled ? (
                    <ShieldAlert className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  ) : !status.configured ? (
                    <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldCheck className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
                        {status.sameAsPrimary
                          ? "Konfigurationsfehler: Identisch mit Haupt-DB"
                          : !status.configured
                          ? "2. Supabase-Projekt noch nicht verbunden"
                          : status.enabled
                          ? "Live-Backup ist AKTIV"
                          : "Live-Backup ist DEAKTIVIERT"}
                      </span>
                      {status.configured && status.enabled && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          Echtzeit-Sync
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                      {status.sameAsPrimary
                        ? "BACKUP_DATABASE_URL zeigt auf dieselbe Datenbank wie DATABASE_URL. Bitte trage ein zweites Supabase-Projekt ein."
                        : !status.configured
                        ? "Trage BACKUP_DATABASE_URL in der .env auf deinem Raspberry Pi ein, um die automatische Spiegelung zu starten."
                        : status.enabled
                        ? "Jede Änderung (Materialien, Bestände, Benutzer, Autos, Links, Notizen & Fotos) wird automatisch ins 2. Projekt gespiegelt."
                        : `Deaktiviert${status.disabledBy ? ` von ${status.disabledBy}` : ""}${
                            status.disabledAt ? ` am ${formatDateTime(status.disabledAt)}` : ""
                          }. Änderungen werden aktuell NICHT gespiegelt!`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Verbindungs- & Sync-Infos */}
              {status.configured && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                      Ziel-Server (2. Supabase-Projekt)
                    </span>
                    <div className="mt-1 flex items-center gap-2 text-xs font-mono font-semibold text-zinc-800 dark:text-zinc-200 break-all">
                      <Database className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span>{status.targetHostHint || "Verbunden"}</span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                      Letzte erfolgreiche Spiegelung
                    </span>
                    <div className="mt-1 flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          status.lastSyncStatus === "ERROR"
                            ? "text-red-500"
                            : status.lastSyncAt
                            ? "text-emerald-500"
                            : "text-zinc-400"
                        }`}
                      />
                      <span>{formatDateTime(status.lastSyncAt)}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Fehlermeldung vom letzten Sync (falls vorhanden) */}
              {status.lastSyncError && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-red-600" />
                    <span>Letzter Sync-Fehler:</span>
                  </div>
                  <p className="font-mono text-[11px] break-all">{status.lastSyncError}</p>
                </div>
              )}

              {/* Übersicht gespiegelter Tabellen */}
              {status.lastSyncSummary && Object.keys(status.lastSyncSummary).length > 0 && (
                <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block mb-2.5">
                    Gespiegelte Datensätze im 2. Supabase-Projekt
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {Object.entries(status.lastSyncSummary).map(([table, count]) => (
                      <div
                        key={table}
                        className="px-2.5 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-center"
                      >
                        <span className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 block">
                          {count}
                        </span>
                        <span className="text-[10px] font-medium text-zinc-500 block truncate">
                          {TABLE_LABELS[table] || table}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Kurzanleitung falls noch nicht in .env konfiguriert */}
              {!status.configured && (
                <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 space-y-2 text-xs text-zinc-700 dark:text-zinc-300">
                  <div className="font-bold text-zinc-900 dark:text-zinc-100">
                    So verbindest du dein 2. Supabase-Projekt (in 2 Minuten):
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-zinc-600 dark:text-zinc-400">
                    <li>
                      Erstelle bei Supabase ein neues, zweites Projekt (z.B. <code>Lagerliste-Backup</code>).
                    </li>
                    <li>
                      Kopiere dort unter <strong>Connect → Transaction/Session Pooler (URI)</strong> die PostgreSQL-URL.
                    </li>
                    <li>
                      Füge auf deinem Raspberry Pi in <code>~/lagerliste/.env</code> diese Zeile hinzu und starte mit <code>pm2 restart lagerliste</code> neu:
                    </li>
                  </ol>
                  <pre className="p-2.5 rounded-xl bg-zinc-900 text-emerald-300 text-[11px] overflow-x-auto font-mono">
                    BACKUP_DATABASE_URL="postgresql://postgres.DEIN-2-PROJEKT:PASSWORT@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"
                  </pre>
                  <p className="text-[11px] text-zinc-500">
                    Alle Tabellen im 2. Projekt werden beim ersten Sync vollautomatisch angelegt!
                  </p>
                </div>
              )}

              {/* Aktions-Bereich */}
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={!status.configured || isSyncingNow || isToggling}
                  className="px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${isSyncingNow ? "animate-spin" : ""}`} />
                  <span>
                    {isSyncingNow
                      ? "Spiegele komplette Datenbank..."
                      : "Jetzt komplett spiegeln"}
                  </span>
                </button>

                {status.enabled ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDisableStep("warning");
                      setMasterKeyInput("");
                      setMasterKeyError(null);
                    }}
                    disabled={isToggling}
                    className="px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-red-50 hover:bg-red-100 dark:bg-red-950/60 dark:hover:bg-red-900/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <Power className="w-4 h-4" />
                    <span>Live-Backup ausschalten</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleEnableBackup}
                    disabled={isToggling}
                    className="px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                  >
                    <Power className="w-4 h-4" />
                    <span>
                      {isToggling ? "Aktiviere & synchronisiere..." : "Live-Backup wieder einschalten"}
                    </span>
                  </button>
                )}
              </div>

              {/* Hinweis zum unveränderlichen Master-Schlüssel */}
              <div className="p-3 rounded-xl bg-zinc-100/80 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5 text-[11px] text-zinc-500">
                <Lock className="w-4 h-4 text-zinc-400 shrink-0" />
                <span>
                  Das Deaktivieren der Live-Spiegelung ist durch einen fest verankerten{" "}
                  <strong className="text-zinc-700 dark:text-zinc-300">Master-Schlüssel</strong>{" "}
                  geschützt, der auch von Administratoren nicht geändert werden kann.
                </span>
              </div>
            </>
          ) : null}
        </div>

        {/* ================================================================
            STUFE 1: WARNMELDUNG BEIM AUSSCHALTEN
           ================================================================ */}
        {disableStep === "warning" && (
          <div className="fixed inset-0 z-[9995] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl border-2 border-red-500 shadow-2xl overflow-hidden">
              <div className="p-6 space-y-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-red-100 dark:bg-red-950 text-red-600 dark:text-red-400 flex items-center justify-center">
                  <AlertTriangle className="w-8 h-8" />
                </div>

                <div className="text-center space-y-2">
                  <h3 className="text-lg font-extrabold text-red-700 dark:text-red-400">
                    WARNUNG: Live-Backup wirklich ausschalten?
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    Wenn du die automatische Spiegelung in das zweite Supabase-Projekt ausschaltest, werden{" "}
                    <strong className="text-red-600 dark:text-red-400">
                      ab sofort KEINE Änderungen
                    </strong>{" "}
                    (Bestandsbuchungen, neue Materialien, Benutzer, Autos oder Monteur-Notizen inkl. Fotos) mehr automatisch gesichert.
                  </p>
                  <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                    Bei einem Ausfall oder versehentlichen Löschen droht unwiederbringlicher Datenverlust!
                  </p>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => setDisableStep("none")}
                    className="flex-1 py-2.5 px-4 rounded-xl font-bold text-xs sm:text-sm bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 transition cursor-pointer"
                  >
                    Abbrechen (Aktiv lassen)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDisableStep("masterkey");
                      setMasterKeyError(null);
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl font-bold text-xs sm:text-sm bg-red-600 hover:bg-red-700 text-white shadow-md transition cursor-pointer"
                  >
                    Trotzdem fortfahren →
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================
            STUFE 2: MASTER-SCHLÜSSEL-ÜBERPRÜFUNG
           ================================================================ */}
        {disableStep === "masterkey" && (
          <div className="fixed inset-0 z-[9996] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl border-2 border-amber-500 shadow-2xl overflow-hidden">
              <form onSubmit={handleConfirmDisableWithMasterKey} className="p-6 space-y-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <KeyRound className="w-8 h-8" />
                </div>

                <div className="text-center space-y-1.5">
                  <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
                    Master-Schlüssel erforderlich
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    Bitte gib zur Sicherheitsüberprüfung den festen{" "}
                    <strong className="text-zinc-700 dark:text-zinc-200">Master-Schlüssel</strong> ein, um die Live-Backup-Spiegelung endgültig auszuschalten.
                  </p>
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    Dieser Schlüssel ist im System fest verankert und kann selbst von Admins nicht geändert werden.
                  </p>
                </div>

                {masterKeyError && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/70 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
                    <span>{masterKeyError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Master-Schlüssel
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showMasterKey ? "text" : "password"}
                      value={masterKeyInput}
                      onChange={(e) => {
                        setMasterKeyInput(e.target.value);
                        setMasterKeyError(null);
                      }}
                      autoFocus
                      autoComplete="off"
                      placeholder="Master-Schlüssel eingeben..."
                      className="w-full pl-10 pr-10 py-2.5 text-sm font-mono rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMasterKey(!showMasterKey)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                      title={showMasterKey ? "Verbergen" : "Anzeigen"}
                    >
                      {showMasterKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDisableStep("none");
                      setMasterKeyInput("");
                      setMasterKeyError(null);
                    }}
                    disabled={isToggling}
                    className="flex-1 py-2.5 px-4 rounded-xl font-bold text-xs sm:text-sm bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 transition cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={isToggling || !masterKeyInput.trim()}
                    className="flex-1 py-2.5 px-4 rounded-xl font-bold text-xs sm:text-sm bg-red-600 hover:bg-red-700 text-white shadow-md transition cursor-pointer disabled:opacity-50"
                  >
                    {isToggling ? "Prüfe Schlüssel..." : "Backup ausschalten"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

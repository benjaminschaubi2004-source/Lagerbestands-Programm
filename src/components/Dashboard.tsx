"use client";

import React, { useState, useTransition } from "react";
import { MaterialWithVarianten, getMaterialien, BuchungInfo, getBuchungen } from "@/actions/materialien";
import { GroesseWithCount, getGroessen } from "@/actions/groessen";
import { UserInfo, getUsers } from "@/actions/users";
import { ActivityLogItem, getActivityLogs } from "@/actions/logs";
import { LagerStatistikData, getLagerStatistik } from "@/actions/statistik";
import { AutoItem, getAutos } from "@/actions/autos";
import { MeldungItem, getMeldungen } from "@/actions/meldungen";
import { WebLinkItem, getWebLinks } from "@/actions/links";
import type { SessionUser } from "@/actions/auth";
import { TechnikerFinder } from "./TechnikerFinder";
import { MaterialienTable } from "./MaterialienTable";
import { GroessenManager } from "./GroessenManager";
import { UserManager } from "./UserManager";
import { ActivityLogView } from "./ActivityLogView";
import { StatistikView } from "./StatistikView";
import { AutosView } from "./AutosView";
import { AdminMeldungenView } from "./AdminMeldungenView";
import { WebLinksView } from "./WebLinksView";
import { OfficeView } from "./OfficeView";
import { UserHeaderBadge } from "./UserHeaderBadge";
import { AndroidAppView } from "./AndroidAppView";
import { AdminBackupOverlay } from "./AdminBackupOverlay";
import { getBackupStatus, BackupStatusInfo } from "@/actions/backup";
import { ToastProvider } from "./Toast";
import Link from "next/link";
import {
  Boxes,
  Ruler,
  Package,
  RefreshCw,
  Wrench,
  ArrowLeft,
  ShieldCheck,
  Users,
  History,
  Smartphone,
  Download,
  Sparkles,
  BarChart3,
  Car,
  MessageSquare,
  Globe,
  Building2,
  Cloud,
  CloudOff,
} from "lucide-react";

interface DashboardProps {
  initialMaterialien: MaterialWithVarianten[];
  initialGroessen: GroesseWithCount[];
  initialUsers: UserInfo[];
  initialLogs: ActivityLogItem[];
  initialStatistik?: LagerStatistikData | null;
  initialAutos?: AutoItem[];
  initialMeldungen?: MeldungItem[];
  initialLinks?: WebLinkItem[];
  currentUser?: SessionUser | null;
  isAdmin?: boolean;
}

export function Dashboard({
  initialMaterialien,
  initialGroessen,
  initialUsers,
  initialLogs,
  initialStatistik,
  initialAutos,
  initialMeldungen,
  initialLinks,
  currentUser,
  isAdmin = true,
}: DashboardProps) {
  const [activeTab, setActiveTab] = useState<
    "materialien" | "statistik" | "autos" | "meldungen" | "links" | "groessen" | "users" | "logs" | "techniker" | "office" | "apk"
  >("materialien");

  const [materialien, setMaterialien] = useState<MaterialWithVarianten[]>(initialMaterialien);
  const [groessen, setGroessen] = useState<GroesseWithCount[]>(initialGroessen);
  const [users, setUsers] = useState<UserInfo[]>(initialUsers);
  const [logs, setLogs] = useState<ActivityLogItem[]>(initialLogs);
  const [statistik, setStatistik] = useState<LagerStatistikData | null>(initialStatistik || null);
  const [autos, setAutos] = useState<AutoItem[]>(initialAutos || []);
  const [meldungen, setMeldungen] = useState<MeldungItem[]>(initialMeldungen || []);
  const [links, setLinks] = useState<WebLinkItem[]>(initialLinks || []);
  const [buchungen, setBuchungen] = useState<BuchungInfo[]>([]);
  const [isBackupOverlayOpen, setIsBackupOverlayOpen] = useState(false);
  const [backupStatus, setBackupStatus] = useState<BackupStatusInfo | null>(null);
  const [isPending, startTransition] = useTransition();

  const reloadData = () => {
    startTransition(async () => {
      try {
        const [mats, grs, buchs, usrs, lgs, stat, freshAutos, freshMeldungen, freshLinks] = await Promise.all([
          getMaterialien(),
          getGroessen(),
          getBuchungen(30),
          getUsers(),
          getActivityLogs({ limit: 150 }),
          getLagerStatistik(),
          getAutos(),
          getMeldungen(),
          getWebLinks(),
        ]);
        setMaterialien(mats);
        setGroessen(grs);
        setBuchungen(buchs);
        setUsers(usrs);
        setLogs(lgs);
        setStatistik(stat);
        setAutos(freshAutos);
        setMeldungen(freshMeldungen);
        setLinks(freshLinks);
      } catch (err) {
        console.error("Fehler beim Aktualisieren der Daten:", err);
      }
    });
  };

  React.useEffect(() => {
    getBuchungen(30).then(setBuchungen).catch(() => {});
    if (!initialStatistik) {
      getLagerStatistik().then(setStatistik).catch(() => {});
    }
    if (!initialAutos) {
      getAutos().then(setAutos).catch(() => {});
    }
    if (!initialMeldungen) {
      getMeldungen().then(setMeldungen).catch(() => {});
    }
    if (!initialLinks) {
      getWebLinks().then(setLinks).catch(() => {});
    }
    if (isAdmin) {
      getBackupStatus()
        .then((res) => {
          if (res.success && res.status) setBackupStatus(res.status);
        })
        .catch(() => {});
    }
  }, [initialStatistik, initialAutos, initialMeldungen, initialLinks, isAdmin]);

  const totalVarianten = materialien.reduce((acc, m) => acc + m.varianten.length, 0);

  return (
    <ToastProvider>
      <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-zinc-50/70 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col">
        {/* Top Header */}
        <header className="bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 sticky top-0 z-30">
          <div className="max-w-7xl w-full mx-auto px-2.5 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between gap-1.5 sm:gap-4 h-14 sm:h-16 w-full max-w-full">
              {/* Logo / Brand */}
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-violet-600 text-white flex items-center justify-center shadow-md shadow-violet-500/20 shrink-0">
                  <ShieldCheck className="w-4 h-4 sm:w-6 sm:h-6" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap sm:flex-nowrap">
                    <span className="font-bold text-sm sm:text-lg tracking-tight bg-gradient-to-r from-violet-600 to-indigo-600 bg-clip-text text-transparent truncate">
                      Lagerliste Admin
                    </span>
                    <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 font-semibold border border-violet-200 dark:border-violet-800 shrink-0">
                      Vollzugriff
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 hidden md:block truncate">
                    Stammdaten, Benutzerverwaltung & Daten-Log
                  </p>
                </div>
              </div>

              {/* Actions, User Badge & Role Switcher */}
              <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                {/* Supabase Live-Backup Status & Overlay Button */}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setIsBackupOverlayOpen(true)}
                    className={`px-2 sm:px-2.5 py-1.5 rounded-lg sm:rounded-xl text-xs font-bold border transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs ${
                      backupStatus && !backupStatus.enabled
                        ? "bg-red-50 dark:bg-red-950/70 hover:bg-red-100 text-red-700 dark:text-red-300 border-red-300 dark:border-red-800"
                        : backupStatus?.configured
                        ? "bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                        : "bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700"
                    }`}
                    title="Supabase Live-Backup Einstellungen & Status öffnen"
                  >
                    {backupStatus && !backupStatus.enabled ? (
                      <CloudOff className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                    ) : (
                      <Cloud
                        className={`w-3.5 h-3.5 ${
                          backupStatus?.configured
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-zinc-500"
                        }`}
                      />
                    )}
                    <span className="hidden sm:inline">
                      {backupStatus && !backupStatus.enabled
                        ? "Backup AUS"
                        : backupStatus?.configured
                        ? "Live-Backup"
                        : "Backup"}
                    </span>
                    {backupStatus?.configured && backupStatus.enabled && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    )}
                  </button>
                )}

                <button
                  onClick={reloadData}
                  disabled={isPending}
                  className="p-1.5 sm:p-2 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                  title="Alle Daten aktualisieren"
                >
                  <RefreshCw className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isPending ? "animate-spin text-violet-600" : ""}`} />
                </button>

                {/* Android APK Download Button (nur Tablet/Desktop, da in Android-App nicht benötigt) */}
                <a
                  href="/downloads/Lagerliste.apk"
                  download="Lagerliste.apk"
                  className="hidden md:flex px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors items-center gap-1.5 shadow-xs shrink-0"
                  title="Lagerliste Android APK herunterladen"
                >
                  <Smartphone className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Live APK</span>
                  <Download className="w-3.5 h-3.5" />
                </a>

                {/* Offline Demo APK Download Button */}
                <a
                  href="/downloads/Lagerliste-Demo.apk"
                  download="Lagerliste-Demo.apk"
                  className="hidden md:flex px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 transition-colors items-center gap-1.5 shadow-xs shrink-0"
                  title="Lagerliste 100% Offline Demo APK herunterladen"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Demo APK</span>
                  <Download className="w-3.5 h-3.5" />
                </a>

                {/* Angemeldeter Benutzer Badge mit Logout */}
                <UserHeaderBadge currentUser={currentUser} targetRoleHint="ADMIN" />

                <Link
                  href="/"
                  className="p-1.5 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 transition-colors flex items-center gap-1.5 shrink-0"
                  title="Rolle wechseln"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Rolle wechseln</span>
                </Link>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="flex gap-2 sm:gap-4 border-t border-zinc-100 dark:border-zinc-800/80 pt-1 -mb-px overflow-x-auto w-full max-w-full">
              {/* 1. Tab: Materialien */}
              <button
                onClick={() => setActiveTab("materialien")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "materialien"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Package className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Lagerliste</span>
                <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 font-semibold">
                  {materialien.length} ({totalVarianten})
                </span>
              </button>

              {/* 2. Tab: Statistik (NEU) */}
              <button
                onClick={() => setActiveTab("statistik")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "statistik"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-500" />
                <span>Statistik</span>
                <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold">
                  Neu
                </span>
              </button>

              {/* 3. Tab: Auto's (Fuhrpark) */}
              <button
                onClick={() => setActiveTab("autos")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "autos"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Car className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-500" />
                <span>Fuhrpark</span>
                {autos.length > 0 && (
                  <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold">
                    {autos.length}
                  </span>
                )}
              </button>

              {/* 4. Tab: Meldungen & Feedback (NEU) */}
              <button
                onClick={() => setActiveTab("meldungen")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "meldungen"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-violet-500" />
                <span>Meldungen</span>
                {meldungen.filter((m) => m.status === "OFFEN").length > 0 ? (
                  <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-rose-600 text-white font-extrabold animate-pulse">
                    {meldungen.filter((m) => m.status === "OFFEN").length}
                  </span>
                ) : meldungen.length > 0 ? (
                  <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 font-semibold">
                    {meldungen.length}
                  </span>
                ) : null}
              </button>

              {/* Tab: Webseiten / Linksammlung */}
              <button
                onClick={() => setActiveTab("links")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "links"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Globe className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-500" />
                <span>Webseiten</span>
                {links.length > 0 && (
                  <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 font-semibold">
                    {links.length}
                  </span>
                )}
              </button>

              {/* 4. Tab: Größen */}
              <button
                onClick={() => setActiveTab("groessen")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "groessen"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Ruler className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Größen</span>
                <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 font-semibold">
                  {groessen.length}
                </span>
              </button>

              {/* 5. Tab: Benutzerverwaltung */}
              <button
                onClick={() => setActiveTab("users")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "users"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Benutzer</span>
                <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 font-bold">
                  {users.length}
                </span>
              </button>

              {/* 6. Tab: Daten-Log */}
              <button
                onClick={() => setActiveTab("logs")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "logs"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <History className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Audit-Log</span>
                <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 font-semibold">
                  {logs.length}
                </span>
              </button>

              {/* 7. Tab: Techniker-Vorschau */}
              <button
                onClick={() => setActiveTab("techniker")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "techniker"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Wrench className="w-4 h-4 text-emerald-500" />
                <span>Monteur-Vorschau</span>
              </button>

              {/* 8. Tab: Office-Vorschau */}
              <button
                onClick={() => setActiveTab("office")}
                className={`flex items-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "office"
                    ? "border-violet-600 text-violet-600 dark:text-violet-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Building2 className="w-4 h-4 text-blue-500" />
                <span>Office-Vorschau</span>
              </button>

              {/* 6. Tab: Android App Download (NEU) */}
              <button
                onClick={() => setActiveTab("apk")}
                className={`flex items-center gap-2 py-3 px-1 border-b-2 font-medium text-sm transition-colors cursor-pointer shrink-0 ${
                  activeTab === "apk"
                    ? "border-indigo-600 text-indigo-600 dark:text-indigo-400 font-bold"
                    : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Smartphone className="w-4 h-4 text-indigo-500" />
                <span>Android App (APK)</span>
                <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold">
                  Download
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-5 overflow-x-hidden">
          {activeTab === "materialien" ? (
            <MaterialienTable
              initialMaterialien={materialien}
              groessen={groessen}
              onChanged={reloadData}
              onOpenGroessenTab={() => setActiveTab("groessen")}
            />
          ) : activeTab === "statistik" ? (
            statistik ? (
              <StatistikView initialData={statistik} userRole="ADMIN" />
            ) : (
              <div className="p-12 text-center text-zinc-500 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-violet-600" />
                <p>Lade Bestands- und Bewegungsstatistiken...</p>
              </div>
            )
          ) : activeTab === "autos" ? (
            <AutosView initialAutos={autos} />
          ) : activeTab === "meldungen" ? (
            <AdminMeldungenView initialMeldungen={meldungen} onChanged={reloadData} />
          ) : activeTab === "links" ? (
            <WebLinksView initialLinks={links} onLinksChanged={reloadData} />
          ) : activeTab === "groessen" ? (
            <GroessenManager initialGroessen={groessen} onChanged={reloadData} />
          ) : activeTab === "users" ? (
            <UserManager initialUsers={users} onChanged={reloadData} />
          ) : activeTab === "logs" ? (
            <ActivityLogView initialLogs={logs} onLogsCleared={reloadData} />
          ) : activeTab === "office" ? (
            <OfficeView
              materialien={materialien}
              initialStatistik={statistik}
              initialAutos={autos}
              initialLinks={links}
            />
          ) : activeTab === "apk" ? (
            <AndroidAppView />
          ) : (
            <TechnikerFinder
              materialien={materialien}
              groessen={groessen}
              buchungen={buchungen}
              autos={autos}
              currentMonteurName={currentUser ? (currentUser.name || currentUser.username) : "Admin"}
              onDataChanged={reloadData}
              isAdmin={isAdmin}
            />
          )}
        </main>

        {/* Admin Live-Backup Overlay (2. Supabase-Projekt + Master-Schlüssel-Schutz) */}
        {isAdmin && (
          <AdminBackupOverlay
            isOpen={isBackupOverlayOpen}
            onClose={() => setIsBackupOverlayOpen(false)}
            onStatusChanged={(freshStatus) => setBackupStatus(freshStatus)}
          />
        )}
      </div>
    </ToastProvider>
  );
}


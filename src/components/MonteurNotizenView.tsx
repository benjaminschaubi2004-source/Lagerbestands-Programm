"use client";

import React, { useState, useMemo, useTransition } from "react";
import {
  MonteurNotizItem,
  getMonteurNotizen,
  deleteMonteurNotiz,
  toggleMonteurNotizErledigt,
  sendNotizToOffice,
} from "@/actions/notizen";
import { MonteurNotizModal } from "./MonteurNotizModal";
import { ConfirmModal } from "./ConfirmModal";
import { QuickErrorReportButton } from "./QuickErrorReportButton";
import { useToast } from "./Toast";
import {
  FileText,
  Plus,
  Search,
  CheckCircle2,
  Circle,
  Briefcase,
  MapPin,
  Package,
  Edit2,
  Trash2,
  Check,
  Flag,
  Share2,
  RefreshCw,
  Calendar,
  User,
  Send,
  Building2,
  CheckCheck,
  Camera,
  Maximize2,
  Download,
  X,
} from "lucide-react";

interface MonteurNotizenViewProps {
  initialNotizen?: MonteurNotizItem[];
  currentMonteurName?: string;
  bereich?: "MONTEUR" | "OFFICE" | string;
  availableMaterialNames?: string[];
  onNotizenChanged?: () => void;
}

const COLOR_MAP: Record<
  string,
  { cardBg: string; border: string; badgeBg: string; text: string }
> = {
  YELLOW: {
    cardBg: "bg-amber-50/80 dark:bg-amber-950/20",
    border: "border-amber-200 dark:border-amber-900/60",
    badgeBg: "bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200",
    text: "text-amber-900 dark:text-amber-100",
  },
  BLUE: {
    cardBg: "bg-blue-50/80 dark:bg-blue-950/20",
    border: "border-blue-200 dark:border-blue-900/60",
    badgeBg: "bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200",
    text: "text-blue-900 dark:text-blue-100",
  },
  GREEN: {
    cardBg: "bg-emerald-50/80 dark:bg-emerald-950/20",
    border: "border-emerald-200 dark:border-emerald-900/60",
    badgeBg: "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200",
    text: "text-emerald-900 dark:text-emerald-100",
  },
  ROSE: {
    cardBg: "bg-rose-50/80 dark:bg-rose-950/20",
    border: "border-rose-200 dark:border-rose-900/60",
    badgeBg: "bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-200",
    text: "text-rose-900 dark:text-rose-100",
  },
  PURPLE: {
    cardBg: "bg-purple-50/80 dark:bg-purple-950/20",
    border: "border-purple-200 dark:border-purple-900/60",
    badgeBg: "bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-200",
    text: "text-purple-900 dark:text-purple-100",
  },
};

export function MonteurNotizenView({
  initialNotizen = [],
  currentMonteurName = "Monteur",
  bereich = "MONTEUR",
  availableMaterialNames = [],
  onNotizenChanged,
}: MonteurNotizenViewProps) {
  const { toast } = useToast();
  const [notizen, setNotizen] = useState<MonteurNotizItem[]>(initialNotizen);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState<"ALL" | "OFFEN" | "ERLEDIGT" | "GESENDET">("ALL");
  const [isPending, startTransition] = useTransition();

  // Modal-Zustände
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingNotiz, setEditingNotiz] = useState<MonteurNotizItem | null>(null);

  // Löschen-Zustand
  const [deletingNotiz, setDeletingNotiz] = useState<MonteurNotizItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Sende-Zustand für einzelne Notizen
  const [isSendingId, setIsSendingId] = useState<number | null>(null);

  // Kopier-Zustand
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Foto-Lightbox Zustand
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  // Sync initialNotizen
  React.useEffect(() => {
    if (initialNotizen && initialNotizen.length > 0) {
      setNotizen(initialNotizen);
    } else {
      getMonteurNotizen(bereich).then(setNotizen).catch(() => {});
    }
  }, [initialNotizen, bereich]);

  // Daten neu laden
  const handleReload = () => {
    startTransition(async () => {
      try {
        const fresh = await getMonteurNotizen(bereich);
        setNotizen(fresh);
        toast("Notizen aktualisiert.");
        if (onNotizenChanged) onNotizenChanged();
      } catch {
        toast("Fehler beim Aktualisieren der Notizen.", "error");
      }
    });
  };

  // Erledigt toggeln
  const handleToggle = async (id: number) => {
    try {
      const res = await toggleMonteurNotizErledigt(id);
      if (res.success) {
        setNotizen((prev) =>
          prev.map((n) => (n.id === id ? { ...n, erledigt: Boolean(res.erledigt) } : n))
        );
        toast(res.erledigt ? "Notiz als erledigt markiert." : "Notiz wieder als offen markiert.");
        if (onNotizenChanged) onNotizenChanged();
      } else {
        toast(res.error || "Fehler beim Umschalten.", "error");
      }
    } catch {
      toast("Netzwerkfehler.", "error");
    }
  };

  // Notiz an das Office senden
  const handleSendToOffice = async (n: MonteurNotizItem) => {
    setIsSendingId(n.id);
    try {
      const res = await sendNotizToOffice(n.id);
      if (res.success && res.notiz) {
        setNotizen((prev) =>
          prev.map((item) =>
            item.id === n.id
              ? { ...item, anOfficeGesendet: true, gesendetAm: new Date() }
              : item
          )
        );
        toast(`Notiz "${n.titel}" erfolgreich an das Office gesendet!`);
        if (onNotizenChanged) onNotizenChanged();
      } else {
        toast(res.error || "Fehler beim Senden an das Office.", "error");
      }
    } catch {
      toast("Netzwerkfehler beim Senden.", "error");
    } finally {
      setIsSendingId(null);
    }
  };

  // Notiz löschen
  const handleConfirmDelete = async () => {
    if (!deletingNotiz) return;
    setIsDeleting(true);

    try {
      const res = await deleteMonteurNotiz(deletingNotiz.id, bereich);
      if (res.success) {
        setNotizen((prev) => prev.filter((n) => n.id !== deletingNotiz.id));
        toast(
          bereich === "OFFICE"
            ? `Notiz "${deletingNotiz.titel}" aus dem Office entfernt (beim Monteur erhalten).`
            : `Notiz "${deletingNotiz.titel}" gelöscht.`
        );
        setDeletingNotiz(null);
        if (onNotizenChanged) onNotizenChanged();
      } else {
        toast(res.error || "Fehler beim Löschen.", "error");
      }
    } catch {
      toast("Netzwerkfehler beim Löschen.", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  // Notiz formatieren & in die Zwischenablage kopieren (z.B. für WhatsApp)
  const handleShare = (n: MonteurNotizItem) => {
    const lines = [`📝 *${n.titel}*`];
    if (n.kommission) lines.push(`💼 Kommission: ${n.kommission}`);
    if (n.baustelle) lines.push(`📍 Baustelle: ${n.baustelle}`);
    if (n.materialName) lines.push(`📦 Material: ${n.materialName}`);
    if (n.fotoUrl) lines.push(`📷 [Foto beigefügt]`);
    lines.push("");
    lines.push(n.inhalt);
    lines.push(`\n— Notiert von ${n.monteurName}`);

    const textToCopy = lines.join("\n");

    navigator.clipboard
      .writeText(textToCopy)
      .then(() => {
        setCopiedId(n.id);
        toast("Notiz formatiert in Zwischenablage kopiert (z.B. für WhatsApp)!");
        setTimeout(() => setCopiedId(null), 2500);
      })
      .catch(() => {
        toast("Kopieren fehlgeschlagen.", "error");
      });
  };

  // Zähler
  const countOffen = useMemo(() => notizen.filter((n) => !n.erledigt).length, [notizen]);
  const countErledigt = useMemo(() => notizen.filter((n) => n.erledigt).length, [notizen]);
  const countGesendet = useMemo(() => notizen.filter((n) => n.anOfficeGesendet).length, [notizen]);

  // Gefilterte Notizen
  const filteredNotizen = useMemo(() => {
    return notizen.filter((n) => {
      // 1. Status Filter
      if (filterStatus === "OFFEN" && n.erledigt) return false;
      if (filterStatus === "ERLEDIGT" && !n.erledigt) return false;
      if (filterStatus === "GESENDET" && !n.anOfficeGesendet) return false;

      // 2. Volltextsuche
      if (searchTerm.trim() !== "") {
        const query = searchTerm.toLowerCase().trim();
        const fullString = [
          n.titel,
          n.inhalt,
          n.kommission || "",
          n.baustelle || "",
          n.materialName || "",
          n.monteurName,
        ]
          .join(" ")
          .toLowerCase();

        return fullString.includes(query);
      }

      return true;
    });
  }, [notizen, filterStatus, searchTerm]);

  const formatDate = (date: Date) => {
    return new Date(date).toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="space-y-4">
      {/* Top Banner mit Hauptaktion */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-xs flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
              {bereich === "OFFICE" ? "Office-Notizblock" : "Monteur-Notizblock"}
            </h2>
            <p className="text-xs text-zinc-500 truncate">
              {bereich === "OFFICE"
                ? "Notizen für das Office & übermittelte Notizen der Monteure"
                : "Private Notizen für den Monteur mit Funktion zum Senden an das Office"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <QuickErrorReportButton
            bereich={bereich === "OFFICE" ? "OFFICE" : "MONTEUR"}
            punkt={bereich === "OFFICE" ? "Office-Notizblock" : "Monteur-Notizblock"}
            absenderName={currentMonteurName}
            variant="compact"
            label="Fehler"
          />
          <button
            type="button"
            onClick={() => {
              setEditingNotiz(null);
              setIsModalOpen(true);
            }}
            className="min-h-[44px] px-4 py-2.5 rounded-xl font-extrabold text-xs text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 shadow-md shadow-indigo-500/20 transition-all flex items-center gap-1.5 cursor-pointer touch-manipulation shrink-0 active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>+ Neue Notiz</span>
          </button>
        </div>
      </div>

      {/* Such- und Status-Filterleiste */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-3 sm:p-4 border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-3">
        {/* Suchfeld */}
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-zinc-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Notizen durchsuchen (Stichwort, Kommission, Baustelle, Material)..."
            className="w-full pl-9 pr-3.5 py-2 text-xs sm:text-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
            >
              Löschen
            </button>
          )}
        </div>

        {/* Status Filter-Tabs */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-800/80 p-1 rounded-xl flex-wrap">
            <button
              type="button"
              onClick={() => setFilterStatus("ALL")}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                filterStatus === "ALL"
                  ? "bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              <span>Alle</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-zinc-200 dark:bg-zinc-600 font-bold">
                {notizen.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus("OFFEN")}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                filterStatus === "OFFEN"
                  ? "bg-amber-600 text-white shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              <span>Offen</span>
              {countOffen > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/20 text-white font-bold">
                  {countOffen}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus("ERLEDIGT")}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                filterStatus === "ERLEDIGT"
                  ? "bg-emerald-600 text-white shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              <span>Erledigt</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-zinc-200 dark:bg-zinc-600 font-bold">
                {countErledigt}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus("GESENDET")}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                filterStatus === "GESENDET"
                  ? "bg-indigo-600 text-white shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              <span>{bereich === "OFFICE" ? "Vom Monteur" : "An Office"}</span>
              {countGesendet > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/20 text-white font-bold">
                  {countGesendet}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={handleReload}
            disabled={isPending}
            className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition cursor-pointer flex items-center gap-1"
            title="Neu laden"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isPending ? "animate-spin text-indigo-600" : ""}`} />
            <span>Aktualisieren</span>
          </button>
        </div>
      </div>

      {/* Liste aller Notizen */}
      {filteredNotizen.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-8 border border-zinc-200 dark:border-zinc-800 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-500 flex items-center justify-center">
            <FileText className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">
              {searchTerm || filterStatus !== "ALL"
                ? "Keine passenden Notizen gefunden"
                : "Noch keine Notizen vorhanden"}
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              {searchTerm || filterStatus !== "ALL"
                ? "Filter zurücksetzen oder Suchbegriff anpassen."
                : "Tippe oben auf '+ Neue Notiz', um Gedanken, Maße, Kommissionen oder Baustellen festzuhalten."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (searchTerm || filterStatus !== "ALL") {
                setSearchTerm("");
                setFilterStatus("ALL");
              } else {
                setEditingNotiz(null);
                setIsModalOpen(true);
              }
            }}
            className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 transition cursor-pointer inline-flex items-center gap-1.5"
          >
            {searchTerm || filterStatus !== "ALL" ? (
              <span>Filter zurücksetzen</span>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>Erste Notiz anlegen</span>
              </>
            )}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredNotizen.map((n) => {
            const farbe = COLOR_MAP[n.farbcode] || COLOR_MAP.YELLOW;
            const isCopied = copiedId === n.id;
            const isEilig = n.prioritaet === "DRINGEND";
            const isWichtig = n.prioritaet === "WICHTIG";
            const isSentToOffice = Boolean(n.anOfficeGesendet);

            return (
              <div
                key={n.id}
                className={`rounded-2xl p-4 border transition-all shadow-xs ${farbe.cardBg} ${farbe.border} ${
                  n.erledigt ? "opacity-65" : ""
                }`}
              >
                {/* Header: Checkbox + Titel + Tags + Priorität */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 flex-1 min-w-0">
                    {/* Abhaken Checkbox */}
                    <button
                      type="button"
                      onClick={() => handleToggle(n.id)}
                      className="mt-0.5 p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer shrink-0 touch-manipulation"
                      title={n.erledigt ? "Als offen markieren" : "Als erledigt markieren"}
                    >
                      {n.erledigt ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="w-5 h-5 text-zinc-400 hover:text-indigo-600" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3
                          className={`font-bold text-sm sm:text-base ${farbe.text} ${
                            n.erledigt ? "line-through text-zinc-500 dark:text-zinc-400" : ""
                          }`}
                        >
                          {n.titel}
                        </h3>

                        {isEilig && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-red-600 text-white flex items-center gap-1 shadow-2xs">
                            <Flag className="w-3 h-3" />
                            Dringend
                          </span>
                        )}

                        {isWichtig && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500 text-white flex items-center gap-1">
                            ⭐ Wichtig
                          </span>
                        )}

                        {/* Status Office-Übermittlung Badge */}
                        {isSentToOffice ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1">
                            <Send className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                            {bereich === "OFFICE"
                              ? `Vom Monteur: ${n.monteurName}`
                              : "An Office übermittelt"}
                          </span>
                        ) : null}

                        {/* Foto Badge - Klickbar zum Öffnen der Großansicht */}
                        {n.fotoUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewImageUrl(n.fotoUrl)}
                            className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white flex items-center gap-1 shadow-xs cursor-pointer transition hover:scale-105"
                            title="Foto im Großformat öffnen"
                          >
                            <Camera className="w-3 h-3 text-white" />
                            <span>📷 Foto öffnen</span>
                          </button>
                        )}
                      </div>

                      {/* Datum & Autor */}
                      <div className="flex items-center gap-2 text-[11px] text-zinc-500 mt-0.5 flex-wrap">
                        <span className="flex items-center gap-1">
                          <User className="w-3 h-3 text-zinc-400" />
                          <span>{n.monteurName}</span>
                        </span>
                        <span>•</span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-zinc-400" />
                          <span>{formatDate(n.createdAt)}</span>
                        </span>
                        {n.gesendetAm && (
                          <>
                            <span>•</span>
                            <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                              Gesendet: {formatDate(n.gesendetAm)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Schnellaktionen oben rechts: Bearbeiten, Teilen, Löschen */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleShare(n)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-indigo-600 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
                      title="Notiz formatiert kopieren (z.B. für WhatsApp)"
                    >
                      {isCopied ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Share2 className="w-4 h-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingNotiz(n);
                        setIsModalOpen(true);
                      }}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-indigo-600 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
                      title="Bearbeiten"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeletingNotiz(n)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
                      title={bereich === "OFFICE" ? "Aus Office entfernen (beim Monteur erhalten)" : "Löschen"}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Notiz-Inhalt (falls Text vorhanden und nicht das Platzhalterwort "(Foto)") */}
                {n.inhalt && n.inhalt.trim() !== "" && n.inhalt.trim() !== "(Foto)" && (
                  <div
                    className={`mt-2.5 text-xs sm:text-sm whitespace-pre-wrap leading-relaxed ${
                      n.erledigt ? "text-zinc-500 line-through" : "text-zinc-800 dark:text-zinc-200"
                    }`}
                  >
                    {n.inhalt}
                  </div>
                )}

                {/* Angehängtes Foto Vorschau mit Klick zum Vergrößern */}
                {n.fotoUrl && (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => setPreviewImageUrl(n.fotoUrl)}
                      className="group relative rounded-xl overflow-hidden border-2 border-emerald-500/30 hover:border-emerald-500 block w-full max-w-sm max-h-64 bg-zinc-950/20 dark:bg-zinc-950/60 cursor-pointer transition-all shadow-xs hover:shadow-md text-left"
                      title="Foto im Großformat öffnen"
                    >
                      <img
                        src={n.fotoUrl}
                        alt={n.titel || "Notizfoto"}
                        className="w-full max-h-64 object-contain rounded-lg transition-transform duration-200 group-hover:scale-[1.02]"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="px-3 py-1.5 rounded-lg bg-black/85 text-white text-xs font-bold flex items-center gap-1.5 shadow-md">
                          <Maximize2 className="w-4 h-4 text-emerald-400" />
                          <span>Tippen zum Vergrößern</span>
                        </span>
                      </div>
                      <div className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-black/75 text-white text-[10px] font-bold flex items-center gap-1 shadow-sm">
                        <Camera className="w-3 h-3 text-emerald-400" />
                        <span>Foto öffnen</span>
                      </div>
                    </button>
                  </div>
                )}

                {/* Footer Chips (Kommission, Baustelle, Material) + Senden-Button */}
                <div className="mt-3 pt-2.5 border-t border-black/5 dark:border-white/5 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex flex-wrap gap-1.5">
                    {n.kommission && (
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800 flex items-center gap-1">
                        <Briefcase className="w-3 h-3 text-indigo-500" />
                        <span>Komm: {n.kommission}</span>
                      </span>
                    )}

                    {n.baustelle && (
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-rose-500" />
                        <span>{n.baustelle}</span>
                      </span>
                    )}

                    {n.materialName && (
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800 flex items-center gap-1">
                        <Package className="w-3 h-3 text-blue-500" />
                        <span>{n.materialName}</span>
                      </span>
                    )}
                  </div>

                  {/* Monteur-Aktion: An Office senden Button (wenn noch nicht gesendet) */}
                  {bereich === "MONTEUR" && !isSentToOffice && (
                    <button
                      type="button"
                      disabled={isSendingId === n.id}
                      onClick={() => handleSendToOffice(n)}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-white/80 dark:bg-zinc-800 hover:bg-indigo-600 hover:text-white dark:hover:bg-indigo-600 border border-indigo-300 dark:border-indigo-700 transition cursor-pointer flex items-center gap-1 shadow-2xs ml-auto"
                      title="Notiz an das Office übermitteln"
                    >
                      <Send className={`w-3 h-3 ${isSendingId === n.id ? "animate-spin" : ""}`} />
                      <span>{isSendingId === n.id ? "Sendet..." : "An Office senden"}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal zum Anlegen / Bearbeiten */}
      {isModalOpen && (
        <MonteurNotizModal
          isOpen={isModalOpen}
          notiz={editingNotiz}
          currentMonteurName={currentMonteurName}
          bereich={bereich}
          availableMaterialNames={availableMaterialNames}
          onClose={() => {
            setIsModalOpen(false);
            setEditingNotiz(null);
          }}
          onSaved={(saved) => {
            setNotizen((prev) => {
              const idx = prev.findIndex((item) => item.id === saved.id);
              if (idx >= 0) {
                const updated = [...prev];
                updated[idx] = saved;
                return updated;
              }
              return [saved, ...prev];
            });
            if (onNotizenChanged) onNotizenChanged();
          }}
        />
      )}

      {/* Sicherheitsabfrage zum Löschen */}
      {deletingNotiz && (
        <ConfirmModal
          isOpen={Boolean(deletingNotiz)}
          title={
            bereich === "OFFICE"
              ? "Notiz aus Office entfernen?"
              : "Notiz wirklich löschen?"
          }
          message={
            bereich === "OFFICE"
              ? deletingNotiz.bereich === "MONTEUR" || deletingNotiz.anOfficeGesendet
                ? `Möchtest du die vom Monteur übermittelte Notiz "${deletingNotiz.titel}" aus der Office-Übersicht entfernen? Die Notiz bleibt beim Monteur ${deletingNotiz.monteurName} weiterhin vollständig erhalten.`
                : `Möchtest du die Notiz "${deletingNotiz.titel}" aus dem Office entfernen?`
              : `Möchtest du die Notiz "${deletingNotiz.titel}" unwiderruflich löschen?`
          }
          confirmText={bereich === "OFFICE" ? "Aus Office entfernen" : "Ja, Notiz löschen"}
          cancelText="Abbrechen"
          isDestructive={true}
          isLoading={isDeleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeletingNotiz(null)}
        />
      )}

      {/* Lightbox / Foto-Großansicht Modal */}
      {previewImageUrl && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-5 bg-black/90 backdrop-blur-md animate-in fade-in duration-150"
          onClick={() => setPreviewImageUrl(null)}
        >
          <div
            className="relative max-w-4xl max-h-[92vh] bg-zinc-900 rounded-2xl overflow-hidden border border-zinc-700 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-3 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-emerald-400" />
                <span>Foto-Detailansicht</span>
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={previewImageUrl}
                  download="notiz-foto.jpg"
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 hover:text-white hover:bg-zinc-700 text-xs font-semibold flex items-center gap-1 transition"
                  title="Foto herunterladen"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Herunterladen</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewImageUrl(null)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
                  title="Schließen"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-2 sm:p-4 flex items-center justify-center overflow-auto max-h-[82vh] bg-zinc-950">
              <img
                src={previewImageUrl}
                alt="Foto in voller Auflösung"
                className="max-h-[78vh] w-auto max-w-full object-contain rounded-xl shadow-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useState, useEffect, useTransition, useMemo } from "react";
import {
  MonteurNotizItem,
  createMonteurNotiz,
  updateMonteurNotiz,
} from "@/actions/notizen";
import { useToast } from "./Toast";
import {
  FileText,
  X,
  Check,
  AlertCircle,
  Briefcase,
  MapPin,
  Package,
  Flag,
  Palette,
  Send,
  Ruler,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Camera,
  Image as ImageIcon,
  Trash2,
  Loader2,
} from "lucide-react";

interface MonteurNotizModalProps {
  isOpen: boolean;
  notiz?: MonteurNotizItem | null;
  currentMonteurName?: string;
  bereich?: "MONTEUR" | "OFFICE" | string;
  availableMaterialNames?: string[];
  initialCalculationText?: string;
  initialTitle?: string;
  onClose: () => void;
  onSaved: (savedNotiz: MonteurNotizItem) => void;
}

const FARBEN: { code: string; label: string; bgClass: string; borderClass: string }[] = [
  { code: "YELLOW", label: "Gelb", bgClass: "bg-amber-100 dark:bg-amber-950/60", borderClass: "border-amber-400 dark:border-amber-700" },
  { code: "BLUE", label: "Blau", bgClass: "bg-blue-100 dark:bg-blue-950/60", borderClass: "border-blue-400 dark:border-blue-700" },
  { code: "GREEN", label: "Grün", bgClass: "bg-emerald-100 dark:bg-emerald-950/60", borderClass: "border-emerald-400 dark:border-emerald-700" },
  { code: "ROSE", label: "Rot", bgClass: "bg-rose-100 dark:bg-rose-950/60", borderClass: "border-rose-400 dark:border-rose-700" },
  { code: "PURPLE", label: "Lila", bgClass: "bg-purple-100 dark:bg-purple-950/60", borderClass: "border-purple-400 dark:border-purple-700" },
];

/**
 * Komprimiert ein Foto im Browser mittels Canvas auf max. 1280px und gute JPEG-Qualität,
 * sodass der Upload blitzschnell und datenbankfreundlich (~100-250 KB) ist.
 */
function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;
        const maxDim = 1280;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0, width, height);
        // Qualität 0.82 bietet gestochen scharfe Details bei geringem Speicherbedarf
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => reject(new Error("Bild konnte nicht geladen werden."));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error("Datei konnte nicht gelesen werden."));
    reader.readAsDataURL(file);
  });
}

export function MonteurNotizModal({
  isOpen,
  notiz,
  currentMonteurName = "Monteur",
  bereich = "MONTEUR",
  availableMaterialNames = [],
  initialCalculationText,
  initialTitle,
  onClose,
  onSaved,
}: MonteurNotizModalProps) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();

  const [titel, setTitel] = useState("");
  const [inhalt, setInhalt] = useState("");
  const [kommission, setKommission] = useState("");
  const [baustelle, setBaustelle] = useState("");
  const [materialName, setMaterialName] = useState("");
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [prioritaet, setPrioritaet] = useState<string>("NORMAL");
  const [farbcode, setFarbcode] = useState<string>("YELLOW");
  const [anOfficeGesendet, setAnOfficeGesendet] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Maßrechner Helper im Modal
  const [showRechnerHelper, setShowRechnerHelper] = useState(false);
  const [helperTyp, setHelperTyp] = useState<"rollladen_kasten" | "rollladen_schiene">("rollladen_kasten");
  const [helperEinheit, setHelperEinheit] = useState<"mm" | "cm">("mm");
  const [helperBreite, setHelperBreite] = useState("");
  const [helperHoehe, setHelperHoehe] = useState("");
  const [helperPosition, setHelperPosition] = useState("");

  const isEditing = Boolean(notiz);

  useEffect(() => {
    if (notiz) {
      setTitel(notiz.titel || "");
      setInhalt(notiz.inhalt === "(Foto)" ? "" : (notiz.inhalt || ""));
      setKommission(notiz.kommission || "");
      setBaustelle(notiz.baustelle || "");
      setMaterialName(notiz.materialName || "");
      setFotoUrl(notiz.fotoUrl || null);
      setPrioritaet(notiz.prioritaet || "NORMAL");
      setFarbcode(notiz.farbcode || "YELLOW");
      setAnOfficeGesendet(Boolean(notiz.anOfficeGesendet));
    } else {
      setTitel(initialTitle || "");
      setInhalt(initialCalculationText || "");
      setKommission("");
      setBaustelle("");
      setMaterialName("");
      setFotoUrl(null);
      setPrioritaet("NORMAL");
      setFarbcode("YELLOW");
      setAnOfficeGesendet(false);
    }
    setFormError(null);
  }, [notiz, isOpen, initialCalculationText, initialTitle]);

  // Foto auswählen oder mit der Kamera aufnehmen
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast("Bitte eine Bilddatei auswählen.", "error");
      return;
    }

    setIsCompressing(true);
    try {
      const compressedDataUrl = await compressImage(file);
      setFotoUrl(compressedDataUrl);
      toast("Foto erfolgreich hinzugefügt!");
    } catch (err) {
      console.error("Fehler beim Verarbeiten des Fotos:", err);
      toast("Fehler beim Laden des Fotos.", "error");
    } finally {
      setIsCompressing(false);
      e.target.value = "";
    }
  };

  // Helper-Berechnung
  const parsedHelperBreiteMm = useMemo(() => {
    const val = parseFloat(helperBreite.replace(",", "."));
    if (isNaN(val) || val <= 0) return null;
    return helperEinheit === "cm" ? Math.round(val * 10) : Math.round(val);
  }, [helperBreite, helperEinheit]);

  const parsedHelperHoeheMm = useMemo(() => {
    const val = parseFloat(helperHoehe.replace(",", "."));
    if (isNaN(val) || val <= 0) return null;
    return helperEinheit === "cm" ? Math.round(val * 10) : Math.round(val);
  }, [helperHoehe, helperEinheit]);

  const helperAbzugBreite = helperTyp === "rollladen_kasten" ? 75 : 20;
  const helperAbzugHoehe = helperTyp === "rollladen_kasten" ? 100 : 0;

  const helperFertigBreite = useMemo(() => {
    if (parsedHelperBreiteMm === null) return null;
    return Math.max(0, parsedHelperBreiteMm - helperAbzugBreite);
  }, [parsedHelperBreiteMm, helperAbzugBreite]);

  const helperFertigHoehe = useMemo(() => {
    if (parsedHelperHoeheMm === null) return null;
    return Math.max(0, parsedHelperHoeheMm - helperAbzugHoehe);
  }, [parsedHelperHoeheMm, helperAbzugHoehe]);

  const canInsertHelper = helperFertigBreite !== null && helperFertigHoehe !== null;

  const handleInsertHelperToText = () => {
    if (!canInsertHelper || parsedHelperBreiteMm === null || parsedHelperHoeheMm === null || helperFertigBreite === null || helperFertigHoehe === null) {
      toast("Bitte erst Breite und Höhe eingeben.", "error");
      return;
    }

    const typName = helperTyp === "rollladen_kasten"
      ? "Rollladenbehang (Kastenzuschnitt -75/-100)"
      : "Rollladenbehang (Schienenzwischenmaß -20)";
    const pos = helperPosition.trim();

    const snippet = [
      `📐 Aufmaß: ${typName}${pos ? ` [${pos}]` : ""}`,
      `• Gemessen: ${parsedHelperBreiteMm} × ${parsedHelperHoeheMm} mm`,
      `• Abzug: B -${helperAbzugBreite} mm | H -${helperAbzugHoehe} mm`,
      `• Zuschnitt: ${helperFertigBreite} × ${helperFertigHoehe} mm (${(helperFertigBreite / 10).toFixed(1)} × ${(helperFertigHoehe / 10).toFixed(1)} cm)`,
    ].join("\n");

    setInhalt((prev) => (prev.trim() ? `${prev.trim()}\n\n${snippet}` : snippet));
    if (!titel.trim()) {
      setTitel(`Aufmaß ${pos || typName}`);
    }
    setHelperBreite("");
    setHelperHoehe("");
    setHelperPosition("");
    setShowRechnerHelper(false);
    toast("Zuschnittsmaße in Notiz eingefügt!");
  };

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedInhalt = inhalt.trim();
    if (!trimmedInhalt && !fotoUrl) {
      setFormError("Bitte geben Sie einen Notiztext oder ein Foto ein.");
      return;
    }

    const trimmedTitel =
      titel.trim() ||
      (trimmedInhalt
        ? trimmedInhalt.slice(0, 40)
        : materialName.trim()
        ? `Foto: ${materialName.trim()}`
        : baustelle.trim()
        ? `Foto: ${baustelle.trim()}`
        : "Foto-Notiz");

    startTransition(async () => {
      try {
        if (isEditing && notiz) {
          const res = await updateMonteurNotiz(notiz.id, {
            titel: trimmedTitel,
            inhalt: trimmedInhalt,
            kommission: kommission.trim() || null,
            baustelle: baustelle.trim() || null,
            materialName: materialName.trim() || null,
            fotoUrl,
            prioritaet,
            farbcode,
            anOfficeGesendet,
          });

          if (res.success && res.notiz) {
            toast(`Notiz "${trimmedTitel}" aktualisiert.`);
            onSaved(res.notiz);
            onClose();
          } else {
            setFormError(res.error || "Fehler beim Aktualisieren der Notiz.");
          }
        } else {
          const res = await createMonteurNotiz({
            titel: trimmedTitel,
            inhalt: trimmedInhalt,
            kommission: kommission.trim() || null,
            baustelle: baustelle.trim() || null,
            materialName: materialName.trim() || null,
            fotoUrl,
            monteurName: currentMonteurName,
            bereich,
            anOfficeGesendet,
            prioritaet,
            farbcode,
          });

          if (res.success && res.notiz) {
            toast(
              anOfficeGesendet
                ? `Notiz "${trimmedTitel}" gespeichert & an das Office übermittelt.`
                : `Notiz "${trimmedTitel}" gespeichert.`
            );
            onSaved(res.notiz);
            onClose();
          } else {
            setFormError(res.error || "Fehler beim Speichern der Notiz.");
          }
        }
      } catch (err: any) {
        setFormError(err.message || "Netzwerkfehler beim Speichern.");
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-lg bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/70 dark:bg-zinc-900/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
                {isEditing ? "Notiz bearbeiten" : "Neue Notiz erstellen"}
              </h2>
              <p className="text-xs text-zinc-500">
                {bereich === "OFFICE" ? "Office-Notiz" : "Monteur-Notiz"} (privat & geschützt)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <span>{formError}</span>
            </div>
          )}

          {/* An Office senden Option (für Monteure besonders wichtig) */}
          {bereich === "MONTEUR" && (
            <div className="p-3.5 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/80 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Send className="w-4 h-4" />
                </div>
                <div>
                  <label htmlFor="anOfficeToggle" className="text-xs font-bold text-zinc-900 dark:text-zinc-100 cursor-pointer block">
                    Diese Notiz an das Office senden
                  </label>
                  <p className="text-[11px] text-zinc-500">
                    Wird im Office-Notizen-Bereich angezeigt (z.B. für Bestellungen oder Rückfragen).
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  id="anOfficeToggle"
                  type="checkbox"
                  checked={anOfficeGesendet}
                  onChange={(e) => setAnOfficeGesendet(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-hidden rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-zinc-600 peer-checked:bg-indigo-600"></div>
              </label>
            </div>
          )}

          {/* Titel */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
              Betreff / Überschrift (optional)
            </label>
            <input
              type="text"
              value={titel}
              onChange={(e) => setTitel(e.target.value)}
              placeholder="z.B. Motor nachmessen, Baustelle Müller, Aufmaß..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Notiztext (Hauptfeld) & Maßrechner-Helper Button */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                Notiz / Inhalt
              </label>
              <button
                type="button"
                onClick={() => setShowRechnerHelper((prev) => !prev)}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1 cursor-pointer bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800"
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>{showRechnerHelper ? "Rechner schließen" : "📐 Maße berechnen"}</span>
                {showRechnerHelper ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            </div>

            {/* Ausklappbarer Maß-Rechner Schnellhelfer */}
            {showRechnerHelper && (
              <div className="mb-3 p-3.5 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/50 border-2 border-indigo-200 dark:border-indigo-800 space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    Aufmaß-Schnellrechner
                  </span>
                  <div className="flex items-center gap-1 bg-white/80 dark:bg-zinc-800 p-0.5 rounded-lg text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setHelperEinheit("mm")}
                      className={`px-2 py-0.5 rounded ${helperEinheit === "mm" ? "bg-indigo-600 text-white" : "text-zinc-500"}`}
                    >
                      mm
                    </button>
                    <button
                      type="button"
                      onClick={() => setHelperEinheit("cm")}
                      className={`px-2 py-0.5 rounded ${helperEinheit === "cm" ? "bg-indigo-600 text-white" : "text-zinc-500"}`}
                    >
                      cm
                    </button>
                  </div>
                </div>

                {/* Profil Auswahl */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setHelperTyp("rollladen_kasten")}
                    className={`p-2 rounded-lg border text-left font-semibold cursor-pointer ${
                      helperTyp === "rollladen_kasten"
                        ? "bg-white dark:bg-zinc-800 border-indigo-600 text-indigo-900 dark:text-indigo-200 shadow-2xs"
                        : "bg-white/50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-700 text-zinc-600"
                    }`}
                  >
                    <div>Kastenzuschnitt</div>
                    <div className="text-[10px] text-zinc-500 font-normal">B -75 | H -100 mm</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHelperTyp("rollladen_schiene")}
                    className={`p-2 rounded-lg border text-left font-semibold cursor-pointer ${
                      helperTyp === "rollladen_schiene"
                        ? "bg-white dark:bg-zinc-800 border-indigo-600 text-indigo-900 dark:text-indigo-200 shadow-2xs"
                        : "bg-white/50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-700 text-zinc-600"
                    }`}
                  >
                    <div>Schienenzwischenmaß</div>
                    <div className="text-[10px] text-zinc-500 font-normal">B -20 mm Luft</div>
                  </button>
                </div>

                {/* Eingabefelder */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 mb-0.5">
                      Breite ({helperEinheit}) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder={helperEinheit === "mm" ? "z.B. 1200" : "120.0"}
                      value={helperBreite}
                      onChange={(e) => setHelperBreite(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 mb-0.5">
                      Höhe ({helperEinheit}) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder={helperEinheit === "mm" ? "z.B. 1500" : "150.0"}
                      value={helperHoehe}
                      onChange={(e) => setHelperHoehe(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 mb-0.5">
                      Position / Fenster
                    </label>
                    <input
                      type="text"
                      placeholder="z.B. Wohnz. links"
                      value={helperPosition}
                      onChange={(e) => setHelperPosition(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                {/* Berechnetes Ergebnis + Einfügen Button */}
                {canInsertHelper ? (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-indigo-200 dark:border-indigo-800">
                    <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                      Fertigmaß: <span className="underline">{helperFertigBreite} × {helperFertigHoehe} mm</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleInsertHelperToText}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1 cursor-pointer shadow-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>In Notiztext einfügen</span>
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-zinc-500 italic">
                    Gib Breite und Höhe ein, um das Maß direkt in den Notiztext einzufügen.
                  </div>
                )}
              </div>
            )}

            <textarea
              rows={3}
              value={inhalt}
              onChange={(e) => setInhalt(e.target.value)}
              placeholder="Schreibe hier alles auf, was wichtig ist: Maße, Besonderheiten, Termine, noch zu erledigende Handgriffe..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 resize-none leading-relaxed"
            />
          </div>

          {/* FOTO-BEREICH: Bild aufnehmen oder auswählen */}
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Foto anfügen</span>
              </span>
              {fotoUrl && (
                <button
                  type="button"
                  onClick={() => setFotoUrl(null)}
                  className="text-xs font-semibold text-red-500 hover:text-red-700 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Foto entfernen</span>
                </button>
              )}
            </div>

            {fotoUrl ? (
              <div className="relative group rounded-xl overflow-hidden border border-zinc-300 dark:border-zinc-700 bg-zinc-900/90 flex items-center justify-center max-h-56">
                <img
                  src={fotoUrl}
                  alt="Vorschau"
                  className="max-h-56 w-auto max-w-full object-contain rounded-xl"
                />
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                  <label className="px-3 py-1.5 rounded-lg bg-white/90 hover:bg-white text-zinc-900 text-xs font-bold cursor-pointer flex items-center gap-1.5 shadow-md">
                    <Camera className="w-3.5 h-3.5" />
                    <span>Anderes Foto wählen</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setFotoUrl(null)}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5 shadow-md"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Löschen</span>
                  </button>
                </div>
              </div>
            ) : (
              <label className="border-2 border-dashed border-zinc-300 dark:border-zinc-700 hover:border-emerald-500 dark:hover:border-emerald-400 rounded-xl p-4 text-center flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors bg-white/60 dark:bg-zinc-800/40">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  disabled={isCompressing}
                  className="hidden"
                />
                {isCompressing ? (
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-600">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Foto wird optimiert...</span>
                  </div>
                ) : (
                  <>
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-xs">
                      <Camera className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">
                        Foto aufnehmen oder Bild auswählen
                      </span>
                      <span className="text-[11px] text-zinc-500 block">
                        Kamera oder Mediathek öffnen (Baustellensituation, Typenschild, Maße)
                      </span>
                    </div>
                  </>
                )}
              </label>
            )}
          </div>

          {/* Optionale Zuordnungen: Kommission & Baustelle & Material */}
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 space-y-3">
            <span className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider block">
              Optionale Zuordnungen (wenn gewünscht):
            </span>

            {/* Kommission */}
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-indigo-500" />
                <span>Kommission</span>
              </label>
              <input
                type="text"
                value={kommission}
                onChange={(e) => setKommission(e.target.value)}
                placeholder="z.B. Komm. 1042 / Müller, BV Schulstraße..."
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Baustelle / Ort */}
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-rose-500" />
                <span>Baustelle / Adresse</span>
              </label>
              <input
                type="text"
                value={baustelle}
                onChange={(e) => setBaustelle(e.target.value)}
                placeholder="z.B. Hauptstraße 12, 1. OG links..."
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-rose-500"
              />
            </div>

            {/* Material */}
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-blue-500" />
                <span>Zugehöriges Material / Artikel</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={materialName}
                  onChange={(e) => setMaterialName(e.target.value)}
                  placeholder="z.B. Simu T5 20Nm, Motorkabel 3m..."
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  list="material-suggestions"
                />
                {availableMaterialNames.length > 0 && (
                  <datalist id="material-suggestions">
                    {availableMaterialNames.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                )}
              </div>
            </div>
          </div>

          {/* Dringlichkeit & Farbcode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {/* Priorität */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5 flex items-center gap-1">
                <Flag className="w-3.5 h-3.5 text-amber-500" />
                <span>Wichtigkeit</span>
              </label>
              <select
                value={prioritaet}
                onChange={(e) => setPrioritaet(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-amber-500"
              >
                <option value="NORMAL">Normal</option>
                <option value="WICHTIG">⭐ Wichtig</option>
                <option value="DRINGEND">🔥 Dringend / Eilt</option>
              </select>
            </div>

            {/* Farbkennzeichnung */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5 flex items-center gap-1">
                <Palette className="w-3.5 h-3.5 text-purple-500" />
                <span>Notiz-Farbe</span>
              </label>
              <div className="flex items-center gap-2">
                {FARBEN.map((f) => (
                  <button
                    type="button"
                    key={f.code}
                    onClick={() => setFarbcode(f.code)}
                    className={`w-7 h-7 rounded-lg border-2 transition-all cursor-pointer ${f.bgClass} ${
                      farbcode === f.code
                        ? "border-zinc-900 dark:border-white scale-110 shadow-xs"
                        : "border-transparent opacity-70 hover:opacity-100"
                    }`}
                    title={f.label}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isPending || isCompressing}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={isPending || isCompressing}
              className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 shadow-md shadow-indigo-500/20 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              <span>{isPending ? "Speichern..." : isEditing ? "Notiz aktualisieren" : "Notiz speichern"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

"use client";

import React, { useState, useMemo } from "react";
import {
  Ruler,
  Scissors,
  Copy,
  Check,
  RotateCcw,
  Plus,
  Trash2,
  Info,
  Sparkles,
  FileText,
  AlertTriangle,
  Calculator,
} from "lucide-react";
import { useToast } from "./Toast";
import { MonteurNotizModal } from "./MonteurNotizModal";
import { QuickErrorReportButton } from "./QuickErrorReportButton";

export type RechnerTyp = "rollladen_kasten" | "rollladen_schiene" | "eigene_rechnung";

interface BerechnungsProfil {
  id: RechnerTyp;
  titel: string;
  untertitel: string;
  kategorie: string;
  abzugBreite: number; // in mm
  abzugHoehe: number; // in mm
  erklaerungBreite: string;
  erklaerungHoehe: string;
  hinweis: string;
}

const BERECHNUNGS_PROFILE: BerechnungsProfil[] = [
  {
    id: "rollladen_kasten",
    titel: "Rollladenbehang – Kastenzuschnitt",
    untertitel: "Breite -75 mm | Höhe -100 mm (10 cm)",
    kategorie: "Rollladen",
    abzugBreite: 75,
    abzugHoehe: 100,
    erklaerungBreite: "Kastenzuschnitt-Abzugsmaß: -75 mm",
    erklaerungHoehe: "Höhen-Abzugsmaß: -100 mm (10 cm)",
    hinweis:
      "Vom gemessenen Maß wird in der Breite 75 mm abgezogen (Kastenzuschnitt) und in der Höhe 100 mm (10 cm).",
  },
  {
    id: "rollladen_schiene",
    titel: "Rollladenbehang – Schienenzwischenmaß",
    untertitel: "Breite -20 mm (2 cm Luft & Arretierung)",
    kategorie: "Rollladen",
    abzugBreite: 20,
    abzugHoehe: 0,
    erklaerungBreite: "Luft & Arretierung Abzug: -20 mm (2 cm) insgesamt",
    erklaerungHoehe: "Kein Höhenabzug (1:1 übernommen)",
    hinweis:
      "Vom Schienenzwischenmaß wird für Luft und Arretierung insgesamt minus 20 mm (2 cm) abgezogen.",
  },
  {
    id: "eigene_rechnung",
    titel: "Eigene Maßrechnung eingeben",
    untertitel: "Freie Formel (z.B. 1250 - 75) oder eigene Abzüge",
    kategorie: "Individuell",
    abzugBreite: 0,
    abzugHoehe: 0,
    erklaerungBreite: "Individuelle Korrektur / Formel",
    erklaerungHoehe: "Individuelle Korrektur / Formel",
    hinweis:
      "Gib hier eine eigene Maß-Formel ein (z.B. (2400 - 40) / 2 oder 1250 - 75) oder berechne Breite & Höhe mit eigenen Abzügen/Zugaben.",
  },
];

interface GespeichertesMass {
  id: string;
  bezeichnung: string;
  profilTitel: string;
  eingabeBreite: number;
  eingabeHoehe: number;
  fertigBreite: number;
  fertigHoehe: number;
  abzugBreite: number;
  abzugHoehe: number;
  formelText?: string;
  formelErgebnis?: number;
  einheitLabel?: string;
  zeitpunkt: string;
}

/**
 * Sicherer mathematischer Ausdrucks-Parser (ohne eval / Function)
 * Unterstützt: Zahlen (Komma oder Punkt), +, -, *, /, ×, ÷, Klammern ( )
 */
function evaluateSafeMathExpression(raw: string): { value: number | null; error?: string } {
  const cleaned = raw
    .replace(/,/g, ".")
    .replace(/[×xX]/g, "*")
    .replace(/[÷:]/g, "/")
    .replace(/\s+/g, "");

  if (!cleaned) return { value: null };
  if (!/^[0-9+\-*/().]+$/.test(cleaned)) {
    return {
      value: null,
      error: "Nur Zahlen und Rechenzeichen (+, -, *, /, Klammern) sind erlaubt.",
    };
  }

  let pos = 0;

  function parseExpression(): number {
    let left = parseTerm();
    while (pos < cleaned.length && (cleaned[pos] === "+" || cleaned[pos] === "-")) {
      const op = cleaned[pos++];
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (pos < cleaned.length && (cleaned[pos] === "*" || cleaned[pos] === "/")) {
      const op = cleaned[pos++];
      const right = parseFactor();
      if (op === "/") {
        if (right === 0) throw new Error("Division durch 0 ist nicht möglich.");
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseFactor(): number {
    if (cleaned[pos] === "+") {
      pos++;
      return parseFactor();
    }
    if (cleaned[pos] === "-") {
      pos++;
      return -parseFactor();
    }
    if (cleaned[pos] === "(") {
      pos++;
      const val = parseExpression();
      if (cleaned[pos] !== ")") {
        throw new Error("Schließende Klammer ')' fehlt.");
      }
      pos++;
      return val;
    }

    const start = pos;
    let hasDot = false;
    while (pos < cleaned.length && ((cleaned[pos] >= "0" && cleaned[pos] <= "9") || cleaned[pos] === ".")) {
      if (cleaned[pos] === ".") {
        if (hasDot) throw new Error("Ungültige Dezimalzahl.");
        hasDot = true;
      }
      pos++;
    }
    if (start === pos) {
      throw new Error("Unvollständige Rechnung.");
    }
    const num = Number(cleaned.slice(start, pos));
    if (!Number.isFinite(num)) {
      throw new Error("Ungültiger Zahlenwert.");
    }
    return num;
  }

  try {
    const result = parseExpression();
    if (pos !== cleaned.length) {
      return { value: null, error: "Ungültige Formel – bitte Eingabe prüfen." };
    }
    if (!Number.isFinite(result)) {
      return { value: null, error: "Ergebnis ist keine gültige Zahl." };
    }
    return { value: Math.round(result * 100) / 100 };
  } catch (err: any) {
    return { value: null, error: err?.message || "Ungültige Formel." };
  }
}

interface MassRechnerProps {
  embeddedIn?: "MONTEUR" | "OFFICE";
  currentMonteurName?: string;
  onNotizSaved?: () => void;
}

export function MassRechner({
  embeddedIn = "MONTEUR",
  currentMonteurName = "Monteur",
  onNotizSaved,
}: MassRechnerProps) {
  const { toast } = useToast();

  const [ausgewaehltesProfilId, setAusgewaehltesProfilId] = useState<RechnerTyp>("rollladen_kasten");
  const [breiteInput, setBreiteInput] = useState<string>("");
  const [hoeheInput, setHoeheInput] = useState<string>("");
  const [raumBezeichnung, setRaumBezeichnung] = useState<string>("");
  const [einheit, setEinheit] = useState<"mm" | "cm">("mm");
  const [merkliste, setMerkliste] = useState<GespeichertesMass[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Eigene Maßrechnung States
  const [eigeneFormelInput, setEigeneFormelInput] = useState<string>("");
  const [eigeneKorrekturBreite, setEigeneKorrekturBreite] = useState<string>("0");
  const [eigeneKorrekturHoehe, setEigeneKorrekturHoehe] = useState<string>("0");

  // Notiz-Modal Integration
  const [isNotizModalOpen, setIsNotizModalOpen] = useState(false);
  const [notizModalTitle, setNotizModalTitle] = useState("");
  const [notizModalText, setNotizModalText] = useState("");

  const profil = useMemo(() => {
    return (
      BERECHNUNGS_PROFILE.find((p) => p.id === ausgewaehltesProfilId) ||
      BERECHNUNGS_PROFILE[0]
    );
  }, [ausgewaehltesProfilId]);

  const isCustomMode = ausgewaehltesProfilId === "eigene_rechnung";

  // Freie Formel auswerten
  const formelAuswertung = useMemo(() => {
    if (!eigeneFormelInput.trim()) return { value: null };
    return evaluateSafeMathExpression(eigeneFormelInput);
  }, [eigeneFormelInput]);

  // Eigene Korrekturwerte in mm (negativ = Abzug, positiv = Zugabe)
  const parsedKorrekturBreiteMm = useMemo(() => {
    const val = parseFloat(eigeneKorrekturBreite.replace(",", "."));
    if (isNaN(val)) return 0;
    return einheit === "cm" ? Math.round(val * 10) : Math.round(val);
  }, [eigeneKorrekturBreite, einheit]);

  const parsedKorrekturHoeheMm = useMemo(() => {
    const val = parseFloat(eigeneKorrekturHoehe.replace(",", "."));
    if (isNaN(val)) return 0;
    return einheit === "cm" ? Math.round(val * 10) : Math.round(val);
  }, [eigeneKorrekturHoehe, einheit]);

  // Berechnung in Millimeter umrechnen
  const parsedBreiteMm = useMemo(() => {
    const val = parseFloat(breiteInput.replace(",", "."));
    if (isNaN(val) || val <= 0) return null;
    return einheit === "cm" ? Math.round(val * 10) : Math.round(val);
  }, [breiteInput, einheit]);

  const parsedHoeheMm = useMemo(() => {
    const val = parseFloat(hoeheInput.replace(",", "."));
    if (isNaN(val) || val <= 0) return null;
    return einheit === "cm" ? Math.round(val * 10) : Math.round(val);
  }, [hoeheInput, einheit]);

  // Aktive Abzüge/Korrekturen
  const effektiverAbzugBreite = isCustomMode ? -parsedKorrekturBreiteMm : profil.abzugBreite;
  const effektiverAbzugHoehe = isCustomMode ? -parsedKorrekturHoeheMm : profil.abzugHoehe;

  // Fertigmaße
  const fertigBreite = useMemo(() => {
    if (parsedBreiteMm === null) return null;
    if (isCustomMode) {
      return Math.max(0, parsedBreiteMm + parsedKorrekturBreiteMm);
    }
    return Math.max(0, parsedBreiteMm - profil.abzugBreite);
  }, [parsedBreiteMm, profil.abzugBreite, isCustomMode, parsedKorrekturBreiteMm]);

  const fertigHoehe = useMemo(() => {
    if (parsedHoeheMm === null) return null;
    if (isCustomMode) {
      return Math.max(0, parsedHoeheMm + parsedKorrekturHoeheMm);
    }
    return Math.max(0, parsedHoeheMm - profil.abzugHoehe);
  }, [parsedHoeheMm, profil.abzugHoehe, isCustomMode, parsedKorrekturHoeheMm]);

  const hatErgebnis = fertigBreite !== null && fertigHoehe !== null;
  const hatFormelErgebnis = isCustomMode && formelAuswertung.value !== null;

  // Kontext für Fehlermeldungen an den Admin
  const errorReportContext = useMemo(() => {
    const lines = [`Berechnungsart: ${profil.titel} (Einheit: ${einheit})`];
    if (raumBezeichnung.trim()) lines.push(`Position: ${raumBezeichnung.trim()}`);
    if (isCustomMode && eigeneFormelInput.trim()) {
      lines.push(
        `Eigene Formel: ${eigeneFormelInput.trim()} = ${
          formelAuswertung.value !== null ? `${formelAuswertung.value} ${einheit}` : formelAuswertung.error || "ungültig"
        }`
      );
    }
    if (breiteInput || hoeheInput) {
      lines.push(`Eingabe: Breite=${breiteInput || "-"} ${einheit}, Höhe=${hoeheInput || "-"} ${einheit}`);
      if (isCustomMode) {
        lines.push(`Eigene Korrektur: B=${eigeneKorrekturBreite} ${einheit}, H=${eigeneKorrekturHoehe} ${einheit}`);
      }
      if (hatErgebnis) {
        lines.push(`Berechnetes Ergebnis: ${fertigBreite} × ${fertigHoehe} mm`);
      }
    }
    return lines.join("\n");
  }, [
    profil.titel,
    einheit,
    raumBezeichnung,
    isCustomMode,
    eigeneFormelInput,
    formelAuswertung,
    breiteInput,
    hoeheInput,
    eigeneKorrekturBreite,
    eigeneKorrekturHoehe,
    hatErgebnis,
    fertigBreite,
    fertigHoehe,
  ]);

  // Maße in Zwischenablage kopieren
  const handleCopyResult = (textToCopy: string, id: string = "main") => {
    navigator.clipboard.writeText(textToCopy);
    setCopiedId(id);
    toast("Maß in Zwischenablage kopiert.");
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Maß zur Merkliste hinzufügen
  const handleAddToMerkliste = () => {
    if (!hatErgebnis || parsedBreiteMm === null || parsedHoeheMm === null || fertigBreite === null || fertigHoehe === null) {
      toast("Bitte erst Breite und Höhe eingeben.", "error");
      return;
    }

    const now = new Date();
    const timeStr = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const bezeichnung = raumBezeichnung.trim() || `Position ${merkliste.length + 1}`;

    const neuerEintrag: GespeichertesMass = {
      id: Math.random().toString(36).substring(2, 9),
      bezeichnung,
      profilTitel: profil.titel,
      eingabeBreite: parsedBreiteMm,
      eingabeHoehe: parsedHoeheMm,
      fertigBreite,
      fertigHoehe,
      abzugBreite: effektiverAbzugBreite,
      abzugHoehe: effektiverAbzugHoehe,
      zeitpunkt: timeStr,
    };

    setMerkliste((prev) => [neuerEintrag, ...prev]);
    toast(`"${bezeichnung}" zur Liste hinzugefügt.`);
    setRaumBezeichnung("");
  };

  // Eigene Formel zur Merkliste hinzufügen
  const handleAddFormelToMerkliste = () => {
    if (!hatFormelErgebnis || formelAuswertung.value === null) {
      toast("Bitte zuerst eine gültige Maßrechnung eingeben.", "error");
      return;
    }
    const now = new Date();
    const timeStr = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const bezeichnung = raumBezeichnung.trim() || `Rechnung ${merkliste.length + 1}`;

    const neuerEintrag: GespeichertesMass = {
      id: Math.random().toString(36).substring(2, 9),
      bezeichnung,
      profilTitel: "Eigene Maßrechnung",
      eingabeBreite: 0,
      eingabeHoehe: 0,
      fertigBreite: 0,
      fertigHoehe: 0,
      abzugBreite: 0,
      abzugHoehe: 0,
      formelText: eigeneFormelInput.trim(),
      formelErgebnis: formelAuswertung.value,
      einheitLabel: einheit,
      zeitpunkt: timeStr,
    };

    setMerkliste((prev) => [neuerEintrag, ...prev]);
    toast(`"${bezeichnung}" zur Liste hinzugefügt.`);
    setRaumBezeichnung("");
  };

  const handleResetInputs = () => {
    setBreiteInput("");
    setHoeheInput("");
    setRaumBezeichnung("");
    setEigeneFormelInput("");
    setEigeneKorrekturBreite("0");
    setEigeneKorrekturHoehe("0");
  };

  const handleCopyAllMerkliste = () => {
    if (merkliste.length === 0) return;
    const lines = merkliste.map((m, idx) =>
      m.formelText
        ? `${idx + 1}. ${m.bezeichnung} (Eigene Rechnung): ${m.formelText} = ${m.formelErgebnis} ${m.einheitLabel || "mm"}`
        : `${idx + 1}. ${m.bezeichnung} (${m.profilTitel}): Zuschnitt ${m.fertigBreite} × ${m.fertigHoehe} mm (Gemessen: ${m.eingabeBreite} × ${m.eingabeHoehe} mm)`
    );
    navigator.clipboard.writeText(lines.join("\n"));
    toast(`${merkliste.length} Positionen kopiert.`);
  };

  // Aktuelles Maß direkt als Notiz vorbereiten
  const handleSaveResultAsNotiz = () => {
    if (!hatErgebnis || parsedBreiteMm === null || parsedHoeheMm === null || fertigBreite === null || fertigHoehe === null) {
      toast("Bitte erst Breite und Höhe berechnen.", "error");
      return;
    }

    const pos = raumBezeichnung.trim();
    const title = pos ? `Aufmaß: ${pos}` : `Aufmaß: ${profil.titel}`;
    const korrBText =
      effektiverAbzugBreite >= 0 ? `-${effektiverAbzugBreite} mm` : `+${Math.abs(effektiverAbzugBreite)} mm`;
    const korrHText =
      effektiverAbzugHoehe >= 0 ? `-${effektiverAbzugHoehe} mm` : `+${Math.abs(effektiverAbzugHoehe)} mm`;

    const text = [
      `📐 Aufmaß: ${profil.titel}${pos ? ` [${pos}]` : ""}`,
      `• Gemessen: ${parsedBreiteMm} × ${parsedHoeheMm} mm`,
      `• Korrektur: Breite ${korrBText} | Höhe ${korrHText}`,
      `• Fertigmaß / Zuschnitt: ${fertigBreite} × ${fertigHoehe} mm (${(fertigBreite / 10).toFixed(1)} × ${(fertigHoehe / 10).toFixed(1)} cm)`,
      `⚠️ Hinweis: Bitte Maße vor Zuschnitt manuell gegenprüfen.`,
    ].join("\n");

    setNotizModalTitle(title);
    setNotizModalText(text);
    setIsNotizModalOpen(true);
  };

  // Freie Formel direkt als Notiz speichern
  const handleSaveFormelAsNotiz = () => {
    if (!hatFormelErgebnis || formelAuswertung.value === null) return;
    const pos = raumBezeichnung.trim();
    const title = pos ? `Maßrechnung: ${pos}` : `Eigene Maßrechnung`;
    const otherUnit =
      einheit === "mm"
        ? `${(formelAuswertung.value / 10).toFixed(1)} cm`
        : `${Math.round(formelAuswertung.value * 10)} mm`;

    const text = [
      `🧮 Eigene Maßrechnung${pos ? ` [${pos}]` : ""}`,
      `• Formel: ${eigeneFormelInput.trim()}`,
      `• Ergebnis: ${formelAuswertung.value} ${einheit} (${otherUnit})`,
      `⚠️ Hinweis: Bitte Ergebnis manuell gegenprüfen.`,
    ].join("\n");

    setNotizModalTitle(title);
    setNotizModalText(text);
    setIsNotizModalOpen(true);
  };

  // Einzelnes Element aus Merkliste als Notiz speichern
  const handleSaveItemAsNotiz = (item: GespeichertesMass) => {
    const title = `Aufmaß: ${item.bezeichnung}`;
    const text = item.formelText
      ? [
          `🧮 Eigene Maßrechnung [${item.bezeichnung}]`,
          `• Formel: ${item.formelText}`,
          `• Ergebnis: ${item.formelErgebnis} ${item.einheitLabel || "mm"}`,
        ].join("\n")
      : [
          `📐 Aufmaß: ${item.profilTitel} [${item.bezeichnung}]`,
          `• Gemessen: ${item.eingabeBreite} × ${item.eingabeHoehe} mm`,
          `• Korrektur: Breite ${item.abzugBreite >= 0 ? `-${item.abzugBreite}` : `+${Math.abs(item.abzugBreite)}`} mm | Höhe ${item.abzugHoehe >= 0 ? `-${item.abzugHoehe}` : `+${Math.abs(item.abzugHoehe)}`} mm`,
          `• Fertigmaß / Zuschnitt: ${item.fertigBreite} × ${item.fertigHoehe} mm (${(item.fertigBreite / 10).toFixed(1)} × ${(item.fertigHoehe / 10).toFixed(1)} cm)`,
        ].join("\n");

    setNotizModalTitle(title);
    setNotizModalText(text);
    setIsNotizModalOpen(true);
  };

  // Komplette Merkliste als Notiz speichern
  const handleSaveMerklisteAsNotiz = () => {
    if (merkliste.length === 0) return;

    const title = `Aufmaßliste (${merkliste.length} Positionen)`;
    const listLines = merkliste.map((m, idx) =>
      m.formelText
        ? `${idx + 1}. ${m.bezeichnung} (Eigene Rechnung):\n   → ${m.formelText} = ${m.formelErgebnis} ${m.einheitLabel || "mm"}`
        : `${idx + 1}. ${m.bezeichnung} (${m.profilTitel}):\n   → Zuschnitt: ${m.fertigBreite} × ${m.fertigHoehe} mm (Gemessen: ${m.eingabeBreite} × ${m.eingabeHoehe} mm)`
    );

    const text = [
      `📐 Aufmaß-Zusammenfassung (${merkliste.length} Positionen)`,
      `Erstellt am: ${new Date().toLocaleDateString("de-DE")} um ${new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`,
      "",
      ...listLines,
    ].join("\n");

    setNotizModalTitle(title);
    setNotizModalText(text);
    setIsNotizModalOpen(true);
  };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-5">
      {/* WICHTIGER WARNHINWEIS: Manuell mehrfach nachprüfen + Fehler an Admin senden */}
      <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-400 dark:border-amber-700 shadow-xs space-y-2.5">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-amber-200/80 dark:bg-amber-900 text-amber-800 dark:text-amber-200 shrink-0 mt-0.5">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="flex-1 space-y-1">
            <h3 className="text-xs sm:text-sm font-extrabold text-amber-950 dark:text-amber-100 uppercase tracking-wide">
              Wichtiger Hinweis – Maße bitte mehrfach manuell nachprüfen!
            </h3>
            <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              Bitte prüfe <strong>jedes berechnete Maß manuell mehrfach selbst nach</strong>, bevor du bestellst oder zuschneidest – solange, bis sichergestellt ist, dass keine Fehler im Maß-Rechner auftreten.
              Solltest du einen Rechenfehler oder ein Problem feststellen, sende bitte sofort eine Meldung an den Admin!
            </p>
          </div>
        </div>
        <div className="flex items-center justify-end">
          <QuickErrorReportButton
            bereich={embeddedIn}
            punkt={`Maß-Rechner (${profil.titel})`}
            kontextDetails={errorReportContext}
            absenderName={currentMonteurName}
            variant="pill"
            label="Problem / Rechenfehler an Admin senden"
          />
        </div>
      </div>

      {/* Header Info */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <Ruler className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <span>Aufmaß- & Abzugsrechner</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-semibold border border-indigo-200 dark:border-indigo-800">
                  {embeddedIn === "OFFICE" ? "Office" : "Monteur"}
                </span>
              </h2>
              <p className="text-xs text-zinc-500">
                Wähle eine Vorlage oder gib deine eigene Maßrechnung direkt ein.
              </p>
            </div>
          </div>

          {/* Maßeinheit Umschalter */}
          <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setEinheit("mm")}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                einheit === "mm"
                  ? "bg-white dark:bg-zinc-700 text-indigo-600 dark:text-indigo-300 shadow-xs font-bold"
                  : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              mm
            </button>
            <button
              type="button"
              onClick={() => setEinheit("cm")}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                einheit === "cm"
                  ? "bg-white dark:bg-zinc-700 text-indigo-600 dark:text-indigo-300 shadow-xs font-bold"
                  : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              cm
            </button>
          </div>
        </div>
      </div>

      {/* SCHRITT 1: BERECHNUNGS-MENÜ (Auswahl) */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
        <label className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 block flex items-center justify-between">
          <span>1. Berechnungsart auswählen</span>
          <span className="text-[11px] font-normal text-zinc-400">Rollladen & Eigene Rechnung</span>
        </label>

        {/* Menü-Kacheln für verschiedene Berechnungsformeln */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {BERECHNUNGS_PROFILE.map((item) => {
            const isSelected = item.id === ausgewaehltesProfilId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setAusgewaehltesProfilId(item.id)}
                className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between ${
                  isSelected
                    ? item.id === "eigene_rechnung"
                      ? "bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-600 text-emerald-950 dark:text-emerald-100 ring-2 ring-emerald-500/20 shadow-xs"
                      : "bg-indigo-50/80 dark:bg-indigo-950/60 border-indigo-600 text-indigo-950 dark:text-indigo-100 ring-2 ring-indigo-500/20 shadow-xs"
                    : "bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-300 hover:border-indigo-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-bold flex items-center gap-1.5">
                    {item.id === "eigene_rechnung" && (
                      <Calculator className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    <span>{item.titel}</span>
                  </span>
                  {isSelected && (
                    <span
                      className={`w-5 h-5 rounded-full text-white flex items-center justify-center shrink-0 ${
                        item.id === "eigene_rechnung" ? "bg-emerald-600" : "bg-indigo-600"
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <div
                  className={`mt-2 text-xs font-semibold ${
                    item.id === "eigene_rechnung"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-indigo-600 dark:text-indigo-400"
                  }`}
                >
                  {item.untertitel}
                </div>
              </button>
            );
          })}
        </div>

        {/* Detailhinweis zur Formel */}
        <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700/60 text-xs text-zinc-600 dark:text-zinc-300 flex items-start gap-2">
          <Info className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
          <span>{profil.hinweis}</span>
        </div>
      </div>

      {/* SCHRITT 2: EINGABE */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {isCustomMode
              ? `2. Eigene Maßrechnung eingeben (${einheit})`
              : `2. Gemessene Maße (${einheit})`}
          </label>
          {(breiteInput || hoeheInput || raumBezeichnung || eigeneFormelInput) && (
            <button
              type="button"
              onClick={handleResetInputs}
              className="text-xs font-medium text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Felder leeren</span>
            </button>
          )}
        </div>

        {/* Optionale Raum-/Positionsangabe */}
        <div>
          <label className="block text-xs font-medium text-zinc-500 mb-1">
            Raum / Fenster / Baustelle (optional)
          </label>
          <input
            type="text"
            placeholder="z.B. Wohnzimmer links, Fenster 1 EG..."
            value={raumBezeichnung}
            onChange={(e) => setRaumBezeichnung(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm border border-zinc-300 dark:border-zinc-700 rounded-xl bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
          />
        </div>

        {/* FREIE MAßFORMEL (im Modus "Eigene Maßrechnung") */}
        {isCustomMode && (
          <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 space-y-3">
            <div>
              <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-200 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Calculator className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Freie Maßrechnung / Formel eingeben</span>
                </span>
                <span className="text-[11px] font-normal text-emerald-700 dark:text-emerald-400">
                  + − × ÷ ( )
                </span>
              </label>
              <input
                type="text"
                placeholder={
                  einheit === "mm"
                    ? "z.B. 1250 - 75  oder  (2400 - 40) / 2"
                    : "z.B. 125,5 - 7,5  oder  (240 - 4) / 2"
                }
                value={eigeneFormelInput}
                onChange={(e) => setEigeneFormelInput(e.target.value)}
                className="w-full px-3.5 py-3 text-base font-mono font-bold border-2 border-emerald-300 dark:border-emerald-700 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
              {eigeneFormelInput.trim() && formelAuswertung.error && (
                <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-semibold">
                  {formelAuswertung.error}
                </p>
              )}
            </div>

            {hatFormelErgebnis && formelAuswertung.value !== null && (
              <div className="p-3.5 rounded-xl bg-emerald-600 text-white space-y-3 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                  <div>
                    <span className="text-[11px] uppercase tracking-wider font-bold text-emerald-100 block">
                      Ergebnis deiner Maßrechnung
                    </span>
                    <div className="text-2xl sm:text-3xl font-black font-mono">
                      {formelAuswertung.value} {einheit}
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-emerald-100">
                    entspricht{" "}
                    {einheit === "mm"
                      ? `${(formelAuswertung.value / 10).toFixed(1)} cm`
                      : `${Math.round(formelAuswertung.value * 10)} mm`}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyResult(
                        `${raumBezeichnung ? `${raumBezeichnung}: ` : ""}${eigeneFormelInput.trim()} = ${formelAuswertung.value} ${einheit}`,
                        "formel"
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-white text-emerald-800 hover:bg-emerald-50 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === "formel" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Kopieren</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddFormelToMerkliste}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer border border-white/20"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Zur Merkliste</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveFormelAsNotiz}
                    className="px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Als Notiz</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ODER: Breite × Höhe mit festen oder eigenen Abzügen/Zugaben */}
        {isCustomMode && (
          <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 pt-1">
            Oder: Breite × Höhe mit eigenem Abzug / eigener Zugabe berechnen
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Gemessene Breite */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
              <span>Gemessene Breite {!isCustomMode && "*"}</span>
              {!isCustomMode && (
                <span className="text-[11px] font-normal text-indigo-600 dark:text-indigo-400">
                  Abzug: -{profil.abzugBreite} mm
                </span>
              )}
            </label>
            <div className="relative">
              <input
                type="number"
                step="any"
                inputMode="decimal"
                placeholder={einheit === "mm" ? "z.B. 1200" : "z.B. 120.0"}
                value={breiteInput}
                onChange={(e) => setBreiteInput(e.target.value)}
                className="w-full pl-3.5 pr-12 py-3 text-base font-bold border-2 border-zinc-200 dark:border-zinc-700 rounded-xl bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-zinc-400">
                {einheit}
              </span>
            </div>

            {isCustomMode && (
              <div>
                <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                  Eigene Korrektur Breite (z.B. -50 oder +20 {einheit})
                </label>
                <input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={eigeneKorrekturBreite}
                  onChange={(e) => setEigeneKorrekturBreite(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-bold border border-zinc-300 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )}

            {!isCustomMode && parsedBreiteMm !== null && parsedBreiteMm < profil.abzugBreite && (
              <p className="text-[11px] text-red-500 font-semibold">
                Eingabemaß muss mindestens {profil.abzugBreite} mm betragen!
              </p>
            )}
          </div>

          {/* Gemessene Höhe */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
              <span>Gemessene Höhe / Länge {!isCustomMode && "*"}</span>
              {!isCustomMode && (
                <span className="text-[11px] font-normal text-indigo-600 dark:text-indigo-400">
                  {profil.abzugHoehe > 0 ? `Abzug: -${profil.abzugHoehe} mm` : "Kein Abzug"}
                </span>
              )}
            </label>
            <div className="relative">
              <input
                type="number"
                step="any"
                inputMode="decimal"
                placeholder={einheit === "mm" ? "z.B. 1500" : "z.B. 150.0"}
                value={hoeheInput}
                onChange={(e) => setHoeheInput(e.target.value)}
                className="w-full pl-3.5 pr-12 py-3 text-base font-bold border-2 border-zinc-200 dark:border-zinc-700 rounded-xl bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-zinc-400">
                {einheit}
              </span>
            </div>

            {isCustomMode && (
              <div>
                <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                  Eigene Korrektur Höhe (z.B. -100 oder +15 {einheit})
                </label>
                <input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={eigeneKorrekturHoehe}
                  onChange={(e) => setEigeneKorrekturHoehe(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-bold border border-zinc-300 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )}

            {!isCustomMode && parsedHoeheMm !== null && parsedHoeheMm < profil.abzugHoehe && (
              <p className="text-[11px] text-red-500 font-semibold">
                Eingabemaß muss mindestens {profil.abzugHoehe} mm betragen!
              </p>
            )}
          </div>
        </div>
      </div>

      {/* SCHRITT 3: BERECHNETES ERGEBNIS (Breite × Höhe) */}
      {hatErgebnis ? (
        <div className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white rounded-2xl p-5 sm:p-6 shadow-lg space-y-4 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs uppercase tracking-wider font-bold text-indigo-200 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              Fertiges Zuschnittsmaß (Bitte manuell nachprüfen!)
            </span>
            <span className="text-xs font-medium text-indigo-200 bg-white/10 px-2.5 py-0.5 rounded-full">
              {profil.titel}
            </span>
          </div>

          {/* Große Anzeige */}
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-white/20 pb-4">
            <div className="text-3xl sm:text-4xl font-black tracking-tight">
              {fertigBreite} × {fertigHoehe} <span className="text-xl sm:text-2xl font-bold text-indigo-200">mm</span>
            </div>
            <div className="text-sm font-semibold text-indigo-100">
              entspricht {(fertigBreite! / 10).toFixed(1)} × {(fertigHoehe! / 10).toFixed(1)} cm
            </div>
          </div>

          {/* Detail-Aufschlüsselung */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="bg-white/10 p-3 rounded-xl space-y-1">
              <span className="font-semibold text-indigo-200 block">Breiten-Berechnung:</span>
              <div className="font-mono text-sm font-bold">
                {parsedBreiteMm} mm{" "}
                {effektiverAbzugBreite > 0
                  ? `- ${effektiverAbzugBreite} mm`
                  : effektiverAbzugBreite < 0
                  ? `+ ${Math.abs(effektiverAbzugBreite)} mm`
                  : "± 0 mm"}{" "}
                = <span className="text-white underline">{fertigBreite} mm</span>
              </div>
              <span className="text-[11px] text-indigo-200 block">{profil.erklaerungBreite}</span>
            </div>

            <div className="bg-white/10 p-3 rounded-xl space-y-1">
              <span className="font-semibold text-indigo-200 block">Höhen-Berechnung:</span>
              <div className="font-mono text-sm font-bold">
                {parsedHoeheMm} mm{" "}
                {effektiverAbzugHoehe > 0
                  ? `- ${effektiverAbzugHoehe} mm`
                  : effektiverAbzugHoehe < 0
                  ? `+ ${Math.abs(effektiverAbzugHoehe)} mm`
                  : "± 0 mm"}{" "}
                = <span className="text-white underline">{fertigHoehe} mm</span>
              </div>
              <span className="text-[11px] text-indigo-200 block">{profil.erklaerungHoehe}</span>
            </div>
          </div>

          {/* Aktionen: Kopieren & Zur Merkliste & Als Notiz speichern */}
          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() =>
                handleCopyResult(
                  `${raumBezeichnung ? `${raumBezeichnung}: ` : ""}${fertigBreite} x ${fertigHoehe} mm`,
                  "main"
                )
              }
              className="px-4 py-2.5 rounded-xl bg-white text-indigo-700 hover:bg-indigo-50 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
            >
              {copiedId === "main" ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>Maße kopieren</span>
            </button>

            <button
              type="button"
              onClick={handleAddToMerkliste}
              className="px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer border border-white/20 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Zur Merkliste</span>
            </button>

            <button
              type="button"
              onClick={handleSaveResultAsNotiz}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs border border-emerald-400/30"
            >
              <FileText className="w-4 h-4" />
              <span>📝 Als Notiz speichern</span>
            </button>
          </div>
        </div>
      ) : !hatFormelErgebnis ? (
        <div className="p-8 rounded-2xl border-2 border-dashed border-zinc-200 dark:border-zinc-800 text-center text-zinc-400 dark:text-zinc-600 space-y-2">
          <Scissors className="w-8 h-8 mx-auto stroke-1" />
          <p className="text-xs font-medium text-zinc-500">
            {isCustomMode
              ? "Gib oben deine eigene Maß-Formel oder Breite & Höhe mit eigener Korrektur ein."
              : "Gib oben Breite und Höhe ein, um das fertige Zuschnittsmaß sofort zu berechnen."}
          </p>
        </div>
      ) : null}

      {/* SCHRITT 4: MERKLISTE / BERECHNETE MAßE */}
      {merkliste.length > 0 && (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                Merkliste ({merkliste.length})
              </span>
              <span className="text-[11px] text-zinc-400">• Zuletzt berechnet</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveMerklisteAsNotiz}
                className="px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 rounded-lg transition-colors flex items-center gap-1 cursor-pointer border border-emerald-200 dark:border-emerald-800"
                title="Alle Maße als zusammengefasste Notiz anlegen"
              >
                <FileText className="w-3.5 h-3.5 text-emerald-600" />
                <span>Als Notiz speichern</span>
              </button>
              <button
                type="button"
                onClick={handleCopyAllMerkliste}
                className="px-2.5 py-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                title="Alle Maße kopieren"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Alle kopieren</span>
              </button>
              <button
                type="button"
                onClick={() => setMerkliste([])}
                className="px-2 py-1 text-xs font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg transition-colors cursor-pointer"
                title="Liste leeren"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {merkliste.map((item) => (
              <div
                key={item.id}
                className="py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/40 rounded-lg px-2 transition-colors"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <span>{item.bezeichnung}</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded font-normal text-zinc-500 bg-zinc-100 dark:bg-zinc-800">
                      {item.profilTitel}
                    </span>
                  </div>
                  <div className="text-zinc-500 font-mono text-[11px]">
                    {item.formelText
                      ? `Formel: ${item.formelText}`
                      : `Gemessen: ${item.eingabeBreite} × ${item.eingabeHoehe} mm (Korrektur B:${item.abzugBreite >= 0 ? `-${item.abzugBreite}` : `+${Math.abs(item.abzugBreite)}`} H:${item.abzugHoehe >= 0 ? `-${item.abzugHoehe}` : `+${Math.abs(item.abzugHoehe)}`})`}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400 text-sm mr-1">
                    {item.formelText
                      ? `${item.formelErgebnis} ${item.einheitLabel || "mm"}`
                      : `${item.fertigBreite} × ${item.fertigHoehe} mm`}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSaveItemAsNotiz(item)}
                    className="p-1.5 rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer"
                    title="Als Notiz anlegen"
                  >
                    <FileText className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyResult(
                        item.formelText
                          ? `${item.bezeichnung}: ${item.formelText} = ${item.formelErgebnis} ${item.einheitLabel || "mm"}`
                          : `${item.bezeichnung}: ${item.fertigBreite} x ${item.fertigHoehe} mm`,
                        item.id
                      )
                    }
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    title="Kopieren"
                  >
                    {copiedId === item.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMerkliste((prev) => prev.filter((m) => m.id !== item.id))}
                    className="p-1.5 rounded-lg text-zinc-300 hover:text-red-500 transition-colors cursor-pointer"
                    title="Löschen"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal zum Speichern als Notiz */}
      {isNotizModalOpen && (
        <MonteurNotizModal
          isOpen={isNotizModalOpen}
          initialTitle={notizModalTitle}
          initialCalculationText={notizModalText}
          bereich={embeddedIn}
          currentMonteurName={currentMonteurName}
          onClose={() => setIsNotizModalOpen(false)}
          onSaved={() => {
            setIsNotizModalOpen(false);
            if (onNotizSaved) onNotizSaved();
          }}
        />
      )}
    </div>
  );
}

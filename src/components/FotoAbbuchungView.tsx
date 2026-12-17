"use client";

import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import type { MaterialWithVarianten } from "@/actions/materialien";
import {
  analyzeAuftragszettelFoto,
  bookFotoAusgabeBatch,
  getFotoScanConfigStatus,
  type FotoScanConfigStatus,
  type BatchAusgabeResult,
} from "@/actions/foto-abbuchung";
import { useToast } from "./Toast";
import {
  Camera,
  Upload,
  ShieldCheck,
  Crop,
  Eraser,
  RotateCw,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Plus,
  Minus,
  Loader2,
  ArrowRight,
  Undo2,
  Check,
  Info,
  RefreshCw,
  PackageMinus,
  EyeOff,
  X,
} from "lucide-react";

interface FotoAbbuchungViewProps {
  materialien: MaterialWithVarianten[];
  bereich: "MONTEUR" | "OFFICE";
  onBooked: () => void;
}

interface CropRect {
  /** Normalisierte Koordinaten (0..1) relativ zum (ggf. gedrehten) Bild */
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RedactionBox {
  /** Normalisierte Koordinaten (0..1) relativ zum (ggf. gedrehten) Bild */
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ReviewRow {
  tempId: string;
  erkanntText: string;
  menge: number;
  varianteId: number | null;
  selected: boolean;
  sicherheit: "hoch" | "mittel" | "niedrig" | "manuell";
  hinweis: string | null;
}

type DragMode =
  | null
  | { type: "move"; startX: number; startY: number; orig: CropRect }
  | { type: "nw" | "ne" | "sw" | "se"; startX: number; startY: number; orig: CropRect }
  | { type: "redact"; startX: number; startY: number };

const PRESET_AUFTRAGSZETTEL: CropRect = { x: 0.18, y: 0.635, w: 0.47, h: 0.145 };
const PRESET_MITTE_BREIT: CropRect = { x: 0.06, y: 0.48, w: 0.88, h: 0.30 };
const PRESET_NAHAUFNAHME: CropRect = { x: 0.04, y: 0.04, w: 0.92, h: 0.92 };
const MIN_CROP_SIZE = 0.08;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function FotoAbbuchungView({
  materialien,
  bereich,
  onBooked,
}: FotoAbbuchungViewProps) {
  const { toast } = useToast();

  // Provider-Konfiguration vom Server laden (zentral im Admin-Bereich steuerbar)
  const [configStatus, setConfigStatus] = useState<FotoScanConfigStatus | null>(null);
  const [showConfigHelp, setShowConfigHelp] = useState(false);

  // Bild-State (bleibt strikt im Browser-RAM, nie auf Disk/DB)
  const [sourceDataUrl, setSourceDataUrl] = useState<string | null>(null);
  const [imageDimensions, setImageDimensions] = useState<{ w: number; h: number } | null>(null);
  const [crop, setCrop] = useState<CropRect>(PRESET_AUFTRAGSZETTEL);
  const [redactions, setRedactions] = useState<RedactionBox[]>([]);
  const [draftRedaction, setDraftRedaction] = useState<RedactionBox | null>(null);
  const [toolMode, setToolMode] = useState<"crop" | "redact">("crop");
  const [privacyConfirmed, setPrivacyConfirmed] = useState(false);
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string | null>(null);

  // Analyse- & Buchungs-State
  const [step, setStep] = useState<"upload" | "crop" | "review" | "done">("upload");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [lastProviderInfo, setLastProviderInfo] = useState<string | null>(null);
  const [reviewRows, setReviewRows] = useState<ReviewRow[]>([]);
  const [isBooking, setIsBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingResult, setBookingResult] = useState<BatchAusgabeResult | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgElementRef = useRef<HTMLImageElement | null>(null);
  const dragModeRef = useRef<DragMode>(null);

  // Flache Map aller Varianten für schnelle Anzeige & Validierung
  const varianteMap = useMemo(() => {
    const map = new Map<
      number,
      {
        id: number;
        materialName: string;
        groesseName: string;
        artikelnummer: string;
        istBestand: number;
        mindestbestand: number;
        lagerort: string | null;
        einheit: string;
      }
    >();
    for (const mat of materialien) {
      for (const v of mat.varianten) {
        map.set(v.id, {
          id: v.id,
          materialName: mat.name,
          groesseName: v.groesse.name,
          artikelnummer: v.artikelnummer,
          istBestand: v.istBestand,
          mindestbestand: v.mindestbestand,
          lagerort: mat.lagerort ?? null,
          einheit: mat.einheit || "Stk.",
        });
      }
    }
    return map;
  }, [materialien]);

  // Config-Status einmal laden
  useEffect(() => {
    let active = true;
    getFotoScanConfigStatus()
      .then((status) => {
        if (!active) return;
        setConfigStatus(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Alle Bilddaten aus dem Speicher entfernen
  const clearAllImageData = useCallback(() => {
    setSourceDataUrl(null);
    setImageDimensions(null);
    setCroppedPreviewUrl(null);
    setRedactions([]);
    setDraftRedaction(null);
    setPrivacyConfirmed(false);
    setAnalyzeError(null);
    setBookingError(null);
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const resetAll = useCallback(() => {
    clearAllImageData();
    setReviewRows([]);
    setBookingResult(null);
    setLastProviderInfo(null);
    setToolMode("crop");
    setCrop(PRESET_AUFTRAGSZETTEL);
    setStep("upload");
  }, [clearAllImageData]);

  // Bild laden & auf handliche Arbeitsgröße (max 1800px) skalieren — komplett lokal im Browser
  const loadImageFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith("image/")) {
        toast("Bitte eine gültige Bilddatei (JPG, PNG, WebP) auswählen.", "error");
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 1800;
          let targetW = img.naturalWidth;
          let targetH = img.naturalHeight;
          if (targetW > maxSide || targetH > maxSide) {
            const scale = maxSide / Math.max(targetW, targetH);
            targetW = Math.round(targetW * scale);
            targetH = Math.round(targetH * scale);
          }
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas nicht verfügbar");
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.9);

          setSourceDataUrl(dataUrl);
          setImageDimensions({ w: targetW, h: targetH });
          // Bei Hochformat (typischer ganzer Auftragszettel) direkt die Materialtabelle vorauswählen,
          // bei Querformat/Nahaufnahme breiteren Rahmen setzen
          setCrop(targetH > targetW * 1.1 ? PRESET_AUFTRAGSZETTEL : PRESET_NAHAUFNAHME);
          setRedactions([]);
          setDraftRedaction(null);
          setToolMode("crop");
          setPrivacyConfirmed(false);
          setAnalyzeError(null);
          setBookingResult(null);
          setStep("crop");
        } catch {
          toast("Das Bild konnte im Browser nicht verarbeitet werden.", "error");
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        toast("Bild konnte nicht geladen werden.", "error");
      };
      img.src = objectUrl;
    },
    [toast]
  );

  // Zwischenablage-Paste unterstützen (Strg+V im Office)
  useEffect(() => {
    if (step !== "upload") return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            loadImageFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [step, loadImageFile]);

  // Bild lokal um 90° im Uhrzeigersinn drehen
  const handleRotate90 = () => {
    if (!sourceDataUrl) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalHeight;
      canvas.height = img.naturalWidth;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      const rotated = canvas.toDataURL("image/jpeg", 0.9);
      setSourceDataUrl(rotated);
      setImageDimensions({ w: canvas.width, h: canvas.height });
      setRedactions([]);
      setCrop(canvas.height > canvas.width * 1.1 ? PRESET_AUFTRAGSZETTEL : PRESET_NAHAUFNAHME);
    };
    img.src = sourceDataUrl;
  };

  // Physischen Zuschnitt + Schwärzungen lokal auf einem frischen Canvas erzeugen
  const renderCroppedDataUrl = useCallback(
    (enhanceForOcr = false): string | null => {
      const img = imgElementRef.current;
      if (!img || !img.complete || img.naturalWidth === 0) return null;

      const srcW = img.naturalWidth;
      const srcH = img.naturalHeight;

      const sx = Math.round(crop.x * srcW);
      const sy = Math.round(crop.y * srcH);
      const sw = Math.max(20, Math.round(crop.w * srcW));
      const sh = Math.max(20, Math.round(crop.h * srcH));

      const isOllama = configStatus?.activeProvider === "ollama";
      const isLocalOcr = configStatus?.activeProvider === "local-ocr";

      // Für Ollama kompakt (max 768px), für Lokal-OCR leicht hochskalieren (~1400px) für klare Buchstaben,
      // für Gemini bis 1400px
      let outW: number;
      let outH: number;
      if (isLocalOcr && enhanceForOcr) {
        const targetLongSide = Math.min(1600, Math.max(1100, Math.max(sw, sh) * 2));
        const scale = targetLongSide / Math.max(sw, sh);
        outW = Math.max(20, Math.round(sw * scale));
        outH = Math.max(20, Math.round(sh * scale));
      } else {
        const maxOut = isOllama ? 768 : 1400;
        const scale = Math.min(1, maxOut / Math.max(sw, sh));
        outW = Math.max(20, Math.round(sw * scale));
        outH = Math.max(20, Math.round(sh * scale));
      }

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

      // Eventuelle Datenschutz-Schwärzungen direkt in die Pixel einbrennen
      if (redactions.length > 0) {
        ctx.fillStyle = "#09090b";
        for (const box of redactions) {
          const rx = ((box.x - crop.x) / crop.w) * outW;
          const ry = ((box.y - crop.y) / crop.h) * outH;
          const rw = (box.w / crop.w) * outW;
          const rh = (box.h / crop.h) * outH;
          ctx.fillRect(rx, ry, rw, rh);
        }
      }

      // Für Lokal-OCR (Tesseract): Blaustift- & Kontrast-Verstärkung direkt im Browser-Canvas
      if (isLocalOcr && enhanceForOcr) {
        try {
          const imgData = ctx.getImageData(0, 0, outW, outH);
          const data = imgData.data;
          let minL = 255;
          let maxL = 0;
          const lum = new Uint8Array(outW * outH);

          // Rot-betontes Graustufenbild hebt blauen Kugelschreiber deutlich gegen graue Tabellenlinien ab
          for (let i = 0, p = 0; i < data.length; i += 4, p++) {
            const v = Math.round(0.72 * data[i] + 0.23 * data[i + 1] + 0.05 * data[i + 2]);
            lum[p] = v;
            if (v < minL) minL = v;
            if (v > maxL) maxL = v;
          }

          const range = Math.max(1, maxL - minL);
          for (let i = 0, p = 0; i < data.length; i += 4, p++) {
            const norm = ((lum[p] - minL) / range) * 255;
            // Sanfte Kontraststreckung für saubere Schriftkanten
            const contrasted = Math.max(0, Math.min(255, Math.round((norm - 128) * 1.45 + 128)));
            data[i] = contrasted;
            data[i + 1] = contrasted;
            data[i + 2] = contrasted;
          }
          ctx.putImageData(imgData, 0, 0);
        } catch {
          // Falls Canvas-Readback fehlschlägt, einfach ohne Kontrastpass fortfahren
        }
      }

      return canvas.toDataURL(
        isLocalOcr && enhanceForOcr ? "image/png" : "image/jpeg",
        isOllama ? 0.82 : 0.86
      );
    },
    [crop, redactions, configStatus?.activeProvider]
  );

  // Live-Vorschau des exakt zugeschnittenen Datenschutz-Ausschnitts aktualisieren
  useEffect(() => {
    if (step !== "crop" || !sourceDataUrl) return;
    const timer = setTimeout(() => {
      const preview = renderCroppedDataUrl();
      if (preview) setCroppedPreviewUrl(preview);
    }, 60);
    return () => clearTimeout(timer);
  }, [step, sourceDataUrl, crop, redactions, renderCroppedDataUrl]);

  // Pointer-Helper für Zuschnitt & Schwärzen-Box
  const getNormalizedPoint = (e: React.PointerEvent): { nx: number; ny: number } | null => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      nx: clamp((e.clientX - rect.left) / rect.width, 0, 1),
      ny: clamp((e.clientY - rect.top) / rect.height, 0, 1),
    };
  };

  const handleStagePointerDown = (
    e: React.PointerEvent,
    explicitHandle?: "move" | "nw" | "ne" | "sw" | "se"
  ) => {
    e.stopPropagation();
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    if (toolMode === "redact" && !explicitHandle) {
      dragModeRef.current = { type: "redact", startX: pt.nx, startY: pt.ny };
      setDraftRedaction({ x: pt.nx, y: pt.ny, w: 0, h: 0 });
      return;
    }

    if (explicitHandle) {
      dragModeRef.current = {
        type: explicitHandle,
        startX: pt.nx,
        startY: pt.ny,
        orig: { ...crop },
      };
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    if (mode.type === "redact") {
      const x = Math.min(mode.startX, pt.nx);
      const y = Math.min(mode.startY, pt.ny);
      const w = Math.abs(pt.nx - mode.startX);
      const h = Math.abs(pt.ny - mode.startY);
      setDraftRedaction({ x, y, w, h });
      return;
    }

    const dx = pt.nx - mode.startX;
    const dy = pt.ny - mode.startY;
    const orig = mode.orig;

    if (mode.type === "move") {
      setCrop({
        x: clamp(orig.x + dx, 0, 1 - orig.w),
        y: clamp(orig.y + dy, 0, 1 - orig.h),
        w: orig.w,
        h: orig.h,
      });
      return;
    }

    let left = orig.x;
    let top = orig.y;
    let right = orig.x + orig.w;
    let bottom = orig.y + orig.h;

    if (mode.type === "nw" || mode.type === "sw") {
      left = clamp(orig.x + dx, 0, right - MIN_CROP_SIZE);
    }
    if (mode.type === "ne" || mode.type === "se") {
      right = clamp(orig.x + orig.w + dx, left + MIN_CROP_SIZE, 1);
    }
    if (mode.type === "nw" || mode.type === "ne") {
      top = clamp(orig.y + dy, 0, bottom - MIN_CROP_SIZE);
    }
    if (mode.type === "sw" || mode.type === "se") {
      bottom = clamp(orig.y + orig.h + dy, top + MIN_CROP_SIZE, 1);
    }

    setCrop({
      x: left,
      y: top,
      w: right - left,
      h: bottom - top,
    });
  };

  const handleStagePointerUp = () => {
    const mode = dragModeRef.current;
    if (mode?.type === "redact" && draftRedaction) {
      if (draftRedaction.w > 0.01 && draftRedaction.h > 0.01) {
        setRedactions((prev) => [...prev, draftRedaction]);
      }
      setDraftRedaction(null);
    }
    dragModeRef.current = null;
  };

  // Analyse starten (sendet AUSSCHLIESSLICH den physisch zugeschnittenen Ausschnitt!)
  const handleAnalyze = async () => {
    if (!privacyConfirmed) {
      toast("Bitte kurz bestätigen, dass im Ausschnitt keine Kundendaten sichtbar sind.", "error");
      return;
    }

    const finalCropped = renderCroppedDataUrl(true);
    if (!finalCropped) {
      toast("Ausschnitt konnte nicht erstellt werden.", "error");
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeError(null);
    setBookingError(null);

    try {
      const res = await analyzeAuftragszettelFoto(finalCropped);
      if (!res.success) {
        setAnalyzeError(res.error || "Erkennung fehlgeschlagen.");
        toast(res.error || "Erkennung fehlgeschlagen.", "error");
        return;
      }

      const items = res.items || [];
      const rows: ReviewRow[] = items.map((it) => ({
        tempId: it.tempId,
        erkanntText: it.erkanntText,
        menge: it.menge,
        varianteId: it.varianteId,
        selected: it.varianteId !== null,
        sicherheit: it.sicherheit,
        hinweis: it.hinweis,
      }));

      setReviewRows(rows);
      setLastProviderInfo(
        res.providerUsed === "local-ocr"
          ? `Lokal-OCR auf Pi 5 (${res.modelUsed || "Tesseract"})`
          : res.providerUsed === "ollama"
          ? `Lokales Ollama (${res.modelUsed || "Vision"})`
          : `Google Gemini (${res.modelUsed || "Vision"})`
      );

      // Datenschutz: Originalfoto sofort nach der Erkennung aus dem Speicher entfernen
      clearAllImageData();
      setStep("review");

      if (rows.length === 0) {
        toast("Keine Material-Zeilen im Ausschnitt erkannt – du kannst Positionen auch manuell ergänzen.", "error");
      } else {
        const matched = rows.filter((r) => r.varianteId !== null).length;
        toast(`${rows.length} Position(en) erkannt (${matched} im Lager zugeordnet).`);
      }
    } catch {
      setAnalyzeError("Unerwarteter Fehler bei der Auswertung.");
      toast("Unerwarteter Fehler bei der Auswertung.", "error");
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Direkt manuelle Sammel-Abbuchung starten (ohne Bild / Fallback)
  const startManualBatch = () => {
    clearAllImageData();
    const firstVarId =
      materialien.find((m) => m.varianten.length > 0)?.varianten[0]?.id ?? null;
    setReviewRows([
      {
        tempId: `manual-${Date.now()}`,
        erkanntText: "Manuelle Position",
        menge: 1,
        varianteId: firstVarId,
        selected: firstVarId !== null,
        sicherheit: "manuell",
        hinweis: null,
      },
    ]);
    setLastProviderInfo("Manuelle Sammel-Abbuchung");
    setStep("review");
  };

  const addManualRow = () => {
    setReviewRows((prev) => [
      ...prev,
      {
        tempId: `manual-${Date.now()}-${prev.length}`,
        erkanntText: "Manuell ergänzt",
        menge: 1,
        varianteId: null,
        selected: false,
        sicherheit: "manuell",
        hinweis: "Bitte Lager-Variante auswählen",
      },
    ]);
  };

  const updateRow = (tempId: string, patch: Partial<ReviewRow>) => {
    setReviewRows((prev) =>
      prev.map((row) => (row.tempId === tempId ? { ...row, ...patch } : row))
    );
  };

  const removeRow = (tempId: string) => {
    setReviewRows((prev) => prev.filter((row) => row.tempId !== tempId));
  };

  // Summierte Mengen pro Variante für Bestandsprüfung
  const totalsPerVariante = useMemo(() => {
    const totals = new Map<number, number>();
    for (const r of reviewRows) {
      if (r.selected && r.varianteId !== null && r.menge > 0) {
        totals.set(r.varianteId, (totals.get(r.varianteId) || 0) + r.menge);
      }
    }
    return totals;
  }, [reviewRows]);

  const selectedBookableRows = useMemo(
    () => reviewRows.filter((r) => r.selected && r.varianteId !== null && r.menge > 0),
    [reviewRows]
  );

  const stockConflictVarianteIds = useMemo(() => {
    const conflicts = new Set<number>();
    for (const [vId, totalMenge] of totalsPerVariante.entries()) {
      const info = varianteMap.get(vId);
      if (!info || info.istBestand < totalMenge) {
        conflicts.add(vId);
      }
    }
    return conflicts;
  }, [totalsPerVariante, varianteMap]);

  const totalUnitsToBook = useMemo(
    () => selectedBookableRows.reduce((sum, r) => sum + r.menge, 0),
    [selectedBookableRows]
  );

  // Bestätigte Sammel-Abbuchung ausführen
  const handleConfirmBooking = async () => {
    if (selectedBookableRows.length === 0) {
      toast("Bitte mindestens eine zugeordnete Material-Position auswählen.", "error");
      return;
    }
    if (stockConflictVarianteIds.size > 0) {
      toast("Mindestens eine Position überschreitet den aktuellen Lagerbestand.", "error");
      return;
    }

    setIsBooking(true);
    setBookingError(null);
    try {
      const payload = selectedBookableRows.map((r) => ({
        varianteId: r.varianteId!,
        menge: r.menge,
      }));
      const res = await bookFotoAusgabeBatch(payload);
      if (!res.success) {
        setBookingError(res.error || "Abbuchung fehlgeschlagen.");
        toast(res.error || "Abbuchung fehlgeschlagen.", "error");
        return;
      }

      setBookingResult(res);
      setStep("done");
      toast(
        `${res.bookedCount} Position(en) (${res.totalUnits} Einheiten) erfolgreich als Minus abgebucht!`
      );
      onBooked();
    } catch {
      setBookingError("Unerwarteter Fehler beim Abbuchen.");
      toast("Unerwarteter Fehler beim Abbuchen.", "error");
    } finally {
      setIsBooking(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Kopf-Karte mit Datenschutz-Garantie & Provider-Status */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-rose-500/20">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                Foto-Abbuchung (Auftragszettel)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Materialverbrauch fotografieren, nur die Tabelle zuschneiden, prüfen &amp; als Minus abbuchen.
              </p>
            </div>
          </div>

          {/* Aktives Erkennungs-Backend (zentral vom Admin gesteuert) */}
          <div className="flex flex-wrap items-center gap-2">
            {configStatus?.activeProvider === "local-ocr" ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                Lokal-OCR aktiv (Pi 5)
              </span>
            ) : configStatus?.activeProvider === "gemini" ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                <Sparkles className="w-3.5 h-3.5" />
                Gemini Vision aktiv
              </span>
            ) : configStatus?.activeProvider === "ollama" ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                Ollama lokal ({configStatus.ollamaModel})
              </span>
            ) : configStatus !== null ? (
              <button
                type="button"
                onClick={() => setShowConfigHelp((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Im Admin unter „Foto-Scan KI“ einrichten
              </button>
            ) : null}

            {step !== "upload" && (
              <button
                type="button"
                onClick={resetAll}
                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Neu starten
              </button>
            )}
          </div>
        </div>

        {/* Datenschutz-Hinweis */}
        <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Datenschutz-Schutz aktiv:</span>{" "}
            Fotos werden <strong>niemals gespeichert</strong> (weder in der Datenbank noch im Protokoll).
            Im nächsten Schritt schneidest du direkt auf deinem Gerät nur die{" "}
            <strong>Materialverbrauch-Tabelle</strong> aus – Kundennamen, Adressen, Telefonnummern und
            Unterschriften werden vorab physisch abgeschnitten und nie gelesen.
          </div>
        </div>

        {/* Einrichtungs-Hinweis falls noch kein Provider im Admin aktiviert */}
        {configStatus && (!configStatus.configured || showConfigHelp) && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-950 dark:text-amber-200 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold flex items-center gap-1.5">
                <Info className="w-4 h-4 text-amber-600 shrink-0" />
                Foto-Erkennung noch nicht eingerichtet
              </div>
              {configStatus.configured && (
                <button
                  type="button"
                  onClick={() => setShowConfigHelp(false)}
                  className="text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                >
                  Ausblenden
                </button>
              )}
            </div>
            <p>
              Der Administrator kann unter <strong>Admin → Foto-Scan KI</strong> direkt{" "}
              <strong>Google Gemini Vision</strong> (inkl. API-Key) oder{" "}
              <strong>lokales Ollama</strong> auswählen und speichern – ohne Server-Neustart oder{" "}
              <code className="font-mono">.env</code>-Änderung.
            </p>
          </div>
        )}

        {/* Schritt-Fortschritt */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {[
            { id: "upload", num: 1, label: "Foto wählen" },
            { id: "crop", num: 2, label: "Tabelle zuschneiden" },
            { id: "review", num: 3, label: "Prüfen & buchen" },
          ].map((s) => {
            const isActive =
              step === s.id || (step === "done" && s.id === "review");
            const isDone =
              (s.id === "upload" && step !== "upload") ||
              (s.id === "crop" && (step === "review" || step === "done")) ||
              step === "done";
            return (
              <div
                key={s.id}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                  isActive
                    ? "bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300"
                    : isDone
                    ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                    : "bg-zinc-50 dark:bg-zinc-800/50 border-zinc-200 dark:border-zinc-800 text-zinc-400"
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] shrink-0 ${
                    isDone
                      ? "bg-emerald-600 text-white"
                      : isActive
                      ? "bg-indigo-600 text-white"
                      : "bg-zinc-200 dark:bg-zinc-700 text-zinc-500"
                  }`}
                >
                  {isDone ? <Check className="w-3 h-3" /> : s.num}
                </span>
                <span className="truncate">{s.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* SCHRITT 1: FOTO AUFNEHMEN ODER HOCHLADEN */}
      {step === "upload" && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            const file = e.dataTransfer.files?.[0];
            if (file) loadImageFile(file);
          }}
          className={`bg-white dark:bg-zinc-900 border-2 border-dashed rounded-2xl p-6 sm:p-8 text-center transition-colors space-y-4 ${
            isDraggingFile
              ? "border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30"
              : "border-zinc-300 dark:border-zinc-700"
          }`}
        >
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) loadImageFile(file);
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) loadImageFile(file);
            }}
          />

          <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
            <Camera className="w-7 h-7" />
          </div>

          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              Auftragszettel fotografieren oder Bild einfügen
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Tipp: Fotografiere am besten direkt den Bereich{" "}
              <strong>„Materialverbrauch &amp; Menge“</strong> – du kannst den Rahmen im nächsten Schritt
              exakt zuschneiden und sensible Bereiche zusätzlich schwärzen.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="min-h-[50px] px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
            >
              <Camera className="w-5 h-5" />
              <span>Kamera öffnen</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[50px] px-5 py-3 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-bold text-sm border border-zinc-200 dark:border-zinc-700 flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
            >
              <Upload className="w-5 h-5" />
              <span>Bild auswählen / einfügen</span>
            </button>
          </div>

          <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-zinc-400">
            <span>{bereich === "OFFICE" ? "Auch per Drag & Drop oder Strg+V möglich" : "Wird erst nach deinem Zuschnitt ausgewertet"}</span>
            <button
              type="button"
              onClick={startManualBatch}
              className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline cursor-pointer"
            >
              Ohne Foto: Manuelle Sammel-Abbuchung öffnen →
            </button>
          </div>
        </div>
      )}

      {/* SCHRITT 2: DATENSCHUTZ-ZUSCHNITT & OPTIONALES SCHWÄRZEN */}
      {step === "crop" && sourceDataUrl && (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm sm:text-base text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Crop className="w-4 h-4 text-indigo-600" />
                Nur die Tabelle „Materialverbrauch &amp; Menge“ markieren
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Alles im dunklen Bereich wird <strong>vor dem Lesen abgeschnitten</strong>. Ecken ziehen oder Rahmen verschieben.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleRotate90}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 flex items-center gap-1 cursor-pointer"
                title="Bild um 90° drehen"
              >
                <RotateCw className="w-3.5 h-3.5" />
                90° drehen
              </button>
              <button
                type="button"
                onClick={() => setToolMode((m) => (m === "crop" ? "redact" : "crop"))}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  toolMode === "redact"
                    ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                    : "bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300"
                }`}
                title="Zusätzliche Bereiche im Bild schwarz abdecken"
              >
                <EyeOff className="w-3.5 h-3.5" />
                {toolMode === "redact" ? "Schwärzen aktiv (fertig)" : "Bereich schwärzen"}
              </button>
              {redactions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRedactions((prev) => prev.slice(0, -1))}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 flex items-center gap-1 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Rückgängig ({redactions.length})
                </button>
              )}
            </div>
          </div>

          {/* Schnell-Vorlagen für Zuschnitt */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-zinc-500 font-semibold mr-1">Schnellwahl:</span>
            <button
              type="button"
              onClick={() => {
                setToolMode("crop");
                setCrop(PRESET_AUFTRAGSZETTEL);
              }}
              className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-semibold hover:bg-indigo-100 cursor-pointer"
            >
              Auftragszettel-Tabelle
            </button>
            <button
              type="button"
              onClick={() => {
                setToolMode("crop");
                setCrop(PRESET_MITTE_BREIT);
              }}
              className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
            >
              Mitte (breiter)
            </button>
            <button
              type="button"
              onClick={() => {
                setToolMode("crop");
                setCrop(PRESET_NAHAUFNAHME);
              }}
              className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
            >
              Nahaufnahme (fast voll)
            </button>
          </div>

          {toolMode === "redact" && (
            <div className="rounded-xl bg-zinc-900 text-zinc-100 px-3 py-2 text-xs flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <Eraser className="w-4 h-4 text-amber-400 shrink-0" />
                Ziehe mit Finger oder Maus Rechtecke über Stellen, die komplett geschwärzt werden sollen.
              </span>
              <button
                type="button"
                onClick={() => setToolMode("crop")}
                className="px-2 py-1 rounded-md bg-white text-zinc-900 font-bold shrink-0 cursor-pointer"
              >
                Zurück zum Rahmen
              </button>
            </div>
          )}

          {/* Interaktive Bild-Bühne */}
          <div className="flex justify-center bg-zinc-950 rounded-2xl p-2 overflow-hidden">
            <div
              ref={stageRef}
              onPointerDown={(e) => handleStagePointerDown(e)}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={handleStagePointerUp}
              className={`relative select-none inline-block max-w-full ${
                toolMode === "redact" ? "cursor-crosshair" : ""
              }`}
              style={{ touchAction: "none" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={imgElementRef}
                src={sourceDataUrl}
                alt="Auftragszettel zum Zuschneiden"
                draggable={false}
                onLoad={() => {
                  const preview = renderCroppedDataUrl();
                  if (preview) setCroppedPreviewUrl(preview);
                }}
                className="block max-h-[60vh] w-auto max-w-full rounded-lg pointer-events-none"
                style={
                  imageDimensions
                    ? { aspectRatio: `${imageDimensions.w} / ${imageDimensions.h}` }
                    : undefined
                }
              />

              {/* Dunkle Datenschutz-Abdeckung außerhalb des Zuschnitts (4 Rechtecke) */}
              <div
                className="absolute left-0 right-0 top-0 bg-black/75 pointer-events-none"
                style={{ height: `${crop.y * 100}%` }}
              />
              <div
                className="absolute left-0 right-0 bottom-0 bg-black/75 pointer-events-none"
                style={{ height: `${Math.max(0, (1 - (crop.y + crop.h)) * 100)}%` }}
              />
              <div
                className="absolute left-0 bg-black/75 pointer-events-none"
                style={{
                  top: `${crop.y * 100}%`,
                  height: `${crop.h * 100}%`,
                  width: `${crop.x * 100}%`,
                }}
              />
              <div
                className="absolute right-0 bg-black/75 pointer-events-none"
                style={{
                  top: `${crop.y * 100}%`,
                  height: `${crop.h * 100}%`,
                  width: `${Math.max(0, (1 - (crop.x + crop.w)) * 100)}%`,
                }}
              />

              {/* Gezeichnete Schwärzungen */}
              {redactions.map((box, i) => (
                <div
                  key={i}
                  className="absolute bg-zinc-950 border border-zinc-700 pointer-events-none"
                  style={{
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.w * 100}%`,
                    height: `${box.h * 100}%`,
                  }}
                />
              ))}
              {draftRedaction && (
                <div
                  className="absolute bg-zinc-950/85 border border-amber-400 pointer-events-none"
                  style={{
                    left: `${draftRedaction.x * 100}%`,
                    top: `${draftRedaction.y * 100}%`,
                    width: `${draftRedaction.w * 100}%`,
                    height: `${draftRedaction.h * 100}%`,
                  }}
                />
              )}

              {/* Aktiver Zuschnitt-Rahmen */}
              <div
                onPointerDown={(e) => {
                  if (toolMode === "crop") handleStagePointerDown(e, "move");
                }}
                className={`absolute border-2 border-emerald-400 shadow-[0_0_0_1px_rgba(0,0,0,0.6)] ${
                  toolMode === "crop" ? "cursor-move" : "pointer-events-none"
                }`}
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.w * 100}%`,
                  height: `${crop.h * 100}%`,
                }}
              >
                <span className="absolute -top-6 left-0 px-2 py-0.5 rounded-md bg-emerald-500 text-white text-[10px] font-bold whitespace-nowrap shadow-xs pointer-events-none">
                  Nur dieser Bereich wird gelesen
                </span>

                {/* 4 große Touch-Ecken */}
                {toolMode === "crop" && (
                  <>
                    <div
                      onPointerDown={(e) => handleStagePointerDown(e, "nw")}
                      className="absolute -top-3 -left-3 w-7 h-7 rounded-full bg-emerald-500 border-2 border-white shadow-md cursor-nwse-resize"
                    />
                    <div
                      onPointerDown={(e) => handleStagePointerDown(e, "ne")}
                      className="absolute -top-3 -right-3 w-7 h-7 rounded-full bg-emerald-500 border-2 border-white shadow-md cursor-nesw-resize"
                    />
                    <div
                      onPointerDown={(e) => handleStagePointerDown(e, "sw")}
                      className="absolute -bottom-3 -left-3 w-7 h-7 rounded-full bg-emerald-500 border-2 border-white shadow-md cursor-nesw-resize"
                    />
                    <div
                      onPointerDown={(e) => handleStagePointerDown(e, "se")}
                      className="absolute -bottom-3 -right-3 w-7 h-7 rounded-full bg-emerald-500 border-2 border-white shadow-md cursor-nwse-resize"
                    />
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Live-Datenschutz-Vorschau: exakt das Bild, das ausgewertet wird */}
          {croppedPreviewUrl && (
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-zinc-700 dark:text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Vorschau des zugeschnittenen Ausschnitts (nur das wird ausgewertet)
                </span>
              </div>
              <div className="flex justify-center bg-white dark:bg-zinc-900 rounded-lg p-2 border border-zinc-200 dark:border-zinc-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={croppedPreviewUrl}
                  alt="Zugeschnittene Materialtabelle"
                  className="max-h-44 w-auto max-w-full rounded object-contain"
                />
              </div>
            </div>
          )}

          {/* Datenschutz-Bestätigung vor dem Start */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 cursor-pointer">
            <input
              type="checkbox"
              checked={privacyConfirmed}
              onChange={(e) => setPrivacyConfirmed(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded accent-emerald-600 shrink-0"
            />
            <span className="text-xs font-medium text-emerald-950 dark:text-emerald-200">
              Ich habe die Vorschau geprüft: Es sind <strong>keine Kundendaten</strong> (Name, Adresse,
              Telefon, Unterschrift) im zugeschnittenen Ausschnitt sichtbar.
            </span>
          </label>

          {analyzeError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{analyzeError}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={resetAll}
              disabled={isAnalyzing}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold text-sm cursor-pointer disabled:opacity-50"
            >
              Anderes Foto wählen
            </button>

            <button
              type="button"
              onClick={handleAnalyze}
              disabled={isAnalyzing || !privacyConfirmed}
              className="min-h-[48px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Materialien werden erkannt…</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Ausschnitt auslesen &amp; prüfen</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* SCHRITT 3: ERKANNTE MATERIALIEN PRÜFEN & BESTÄTIGEN */}
      {step === "review" && (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-zinc-800">
            <div>
              <h3 className="font-bold text-sm sm:text-base text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <PackageMinus className="w-4 h-4 text-rose-600" />
                Erkannte Materialien prüfen &amp; bestätigen
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Das Originalfoto wurde bereits aus dem Speicher gelöscht. Prüfe Zuordnung &amp; Mengen vor der Abbuchung.
                {lastProviderInfo ? ` (${lastProviderInfo})` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={addManualRow}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Position hinzufügen
            </button>
          </div>

          {reviewRows.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                Keine Materialzeilen erkannt.
              </p>
              <p className="text-xs text-zinc-500">
                Du kannst ein neues Foto mit engerem Zuschnitt aufnehmen oder Positionen manuell hinzufügen.
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={resetAll}
                  className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  Neues Foto
                </button>
                <button
                  type="button"
                  onClick={addManualRow}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-xs font-bold text-white cursor-pointer"
                >
                  + Position manuell hinzufügen
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {reviewRows.map((row) => {
                const vInfo = row.varianteId !== null ? varianteMap.get(row.varianteId) ?? null : null;
                const gesamtFuerVariante =
                  row.varianteId !== null ? totalsPerVariante.get(row.varianteId) || 0 : 0;
                const hasStockConflict =
                  row.selected &&
                  row.varianteId !== null &&
                  stockConflictVarianteIds.has(row.varianteId);
                const neuerBestand = vInfo ? vInfo.istBestand - gesamtFuerVariante : null;

                return (
                  <div
                    key={row.tempId}
                    className={`rounded-xl border p-3.5 transition-colors space-y-2.5 ${
                      hasStockConflict
                        ? "border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/25"
                        : row.selected && vInfo
                        ? "border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/30 dark:bg-indigo-950/20"
                        : "border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/30 opacity-85"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          disabled={row.varianteId === null}
                          onChange={(e) => updateRow(row.tempId, { selected: e.target.checked })}
                          className="mt-0.5 w-4 h-4 rounded accent-rose-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 break-words">
                              Zettel: „{row.erkanntText}“
                            </span>
                            {row.sicherheit === "hoch" && vInfo && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                                Sicher zugeordnet
                              </span>
                            )}
                            {row.sicherheit === "mittel" && vInfo && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                                Bitte prüfen
                              </span>
                            )}
                            {!vInfo && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300">
                                Nicht im Lager (wird übersprungen)
                              </span>
                            )}
                          </div>
                          {row.hinweis && (
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {row.hinweis}
                            </p>
                          )}
                        </div>
                      </label>

                      <button
                        type="button"
                        onClick={() => removeRow(row.tempId)}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer shrink-0"
                        title="Position entfernen"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-center">
                      {/* Lager-Variante auswählen */}
                      <select
                        value={row.varianteId ?? ""}
                        onChange={(e) => {
                          const nextId = e.target.value ? Number(e.target.value) : null;
                          updateRow(row.tempId, {
                            varianteId: nextId,
                            selected: nextId !== null,
                          });
                        }}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">— Nicht im Lager / Überspringen —</option>
                        {materialien.map((mat) => (
                          <optgroup
                            key={mat.id}
                            label={`${mat.name}${mat.lagerort ? ` (${mat.lagerort})` : ""}`}
                          >
                            {mat.varianten.map((v) => (
                              <option key={v.id} value={v.id}>
                                {mat.name} – {v.groesse.name} [{v.artikelnummer}] (Bestand: {v.istBestand}{" "}
                                {mat.einheit || "Stk."})
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>

                      {/* Mengen-Steuerung */}
                      <div className="flex items-center justify-between sm:justify-end gap-1.5">
                        <span className="text-xs font-semibold text-zinc-500 sm:hidden">Menge:</span>
                        <div className="inline-flex items-center rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden">
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.tempId, { menge: Math.max(1, row.menge - 1) })
                            }
                            className="w-10 h-10 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                            aria-label="Menge verringern"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={9999}
                            value={row.menge}
                            onChange={(e) => {
                              const parsed = Number.parseInt(e.target.value, 10);
                              updateRow(row.tempId, {
                                menge: Number.isFinite(parsed) && parsed > 0 ? parsed : 1,
                              });
                            }}
                            className="w-14 h-10 text-center font-extrabold text-sm bg-transparent text-zinc-900 dark:text-zinc-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.tempId, { menge: Math.min(9999, row.menge + 1) })
                            }
                            className="w-10 h-10 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                            aria-label="Menge erhöhen"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Bestands-Vorschau */}
                    {vInfo && row.selected && (
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg ${
                          hasStockConflict
                            ? "bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-bold"
                            : "bg-white/80 dark:bg-zinc-900/80 text-zinc-600 dark:text-zinc-300"
                        }`}
                      >
                        <span>
                          Aktuell: <strong>{vInfo.istBestand} {vInfo.einheit}</strong>
                          {" "}
                          <ArrowRight className="w-3 h-3 inline" />{" "}
                          Neu:{" "}
                          <strong
                            className={
                              hasStockConflict
                                ? "text-rose-700 dark:text-rose-300"
                                : "text-emerald-700 dark:text-emerald-400"
                            }
                          >
                            {neuerBestand} {vInfo.einheit}
                          </strong>
                        </span>
                        {hasStockConflict ? (
                          <span className="flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Nicht genügend Bestand auf Lager!
                          </span>
                        ) : (
                          <span className="text-rose-600 dark:text-rose-400 font-extrabold">
                            - {row.menge} {vInfo.einheit}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {bookingError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{bookingError}</span>
            </div>
          )}

          {/* Bestätigungs-Fußzeile */}
          <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-zinc-600 dark:text-zinc-400">
              <span className="font-bold text-zinc-900 dark:text-zinc-100">
                {selectedBookableRows.length} Position(en)
              </span>{" "}
              ausgewählt · insgesamt{" "}
              <span className="font-extrabold text-rose-600 dark:text-rose-400">
                - {totalUnitsToBook} Einheiten
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                onClick={resetAll}
                disabled={isBooking}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold text-sm cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <X className="w-4 h-4" />
                Abbrechen
              </button>

              <button
                type="button"
                onClick={handleConfirmBooking}
                disabled={
                  isBooking ||
                  selectedBookableRows.length === 0 ||
                  stockConflictVarianteIds.size > 0
                }
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-extrabold text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isBooking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Wird abgebucht…</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Bestätigen &amp; als Minus abbuchen</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SCHRITT 4: ERFOLGS-ZUSAMMENFASSUNG */}
      {step === "done" && bookingResult?.summary && (
        <div className="bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-zinc-900 dark:text-zinc-100">
                Abbuchung erfolgreich durchgeführt!
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {bookingResult.bookedCount} Material-Position(en) wurden als Ausgang gebucht. Es wurden keine
                Fotos oder Kundendaten gespeichert.
              </p>
            </div>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40">
            {bookingResult.summary.map((item) => (
              <div
                key={item.varianteId}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
              >
                <div>
                  <div className="font-bold text-zinc-900 dark:text-zinc-100">
                    {item.materialName} – {item.groesseName}
                  </div>
                  <div className="text-[11px] text-zinc-500 font-mono">
                    {item.artikelnummer} · Bestand: {item.bestandVorher} ➔{" "}
                    <span className="font-bold text-zinc-800 dark:text-zinc-200">
                      {item.bestandNachher} {item.einheit}
                    </span>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 shrink-0">
                  - {item.menge} {item.einheit}
                </span>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={resetAll}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center gap-2 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Nächsten Auftragszettel scannen</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

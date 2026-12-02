"use server";

import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  BackupStatusInfo,
  getBackupStatusInternal,
  runFullBackupSync,
  setBackupEnabledState,
  verifyBackupMasterKey,
} from "@/lib/backupSync";

export type { BackupStatusInfo };

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    return null;
  }
  return user;
}

async function logBackupEvent(
  aktion: string,
  beschreibung: string,
  details: string,
  user: { id: number; username: string; role: string }
) {
  try {
    await db.activityLog.create({
      data: {
        bereich: "ADMIN",
        aktion,
        beschreibung,
        username: user.username,
        userRole: user.role,
        userId: user.id,
        details,
      },
    });
  } catch (err) {
    console.warn("Konnte Backup-Event nicht im ActivityLog speichern:", err);
  }
}

/**
 * Liefert den aktuellen Status der Supabase-Live-Spiegelung (nur für Admins)
 */
export async function getBackupStatus(): Promise<{
  success: boolean;
  status?: BackupStatusInfo;
  error?: string;
}> {
  const admin = await requireAdmin();
  if (!admin) {
    return { success: false, error: "Nur Administratoren dürfen den Backup-Status einsehen." };
  }

  try {
    const status = await getBackupStatusInternal();
    return { success: true, status };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Backup-Status konnte nicht geladen werden.",
    };
  }
}

/**
 * Spiegelt die komplette Datenbank sofort in das zweite Supabase-Projekt
 */
export async function triggerManualBackupSync(): Promise<{
  success: boolean;
  status?: BackupStatusInfo;
  error?: string;
}> {
  const admin = await requireAdmin();
  if (!admin) {
    return { success: false, error: "Nur Administratoren dürfen eine Synchronisation starten." };
  }

  const res = await runFullBackupSync(true);
  const status = await getBackupStatusInternal();

  if (res.success) {
    await logBackupEvent(
      "BACKUP_SYNC",
      `Manuelle Voll-Synchronisation zum 2. Supabase-Projekt erfolgreich ausgeführt.`,
      res.summary ? JSON.stringify(res.summary) : "Komplette Datenbank gespiegelt",
      admin
    );
    return { success: true, status };
  }

  return {
    success: false,
    status,
    error: res.error || "Fehler bei der Synchronisation.",
  };
}

/**
 * Schaltet die Live-Synchronisation AUS – nur mit unveränderlichem Master-Schlüssel!
 */
export async function disableBackupSyncWithMasterKey(masterKey: string): Promise<{
  success: boolean;
  status?: BackupStatusInfo;
  error?: string;
}> {
  const admin = await requireAdmin();
  if (!admin) {
    return { success: false, error: "Keine Berechtigung. Nur Administratoren können diese Aktion ausführen." };
  }

  const isValidKey = verifyBackupMasterKey(masterKey);
  if (!isValidKey) {
    await logBackupEvent(
      "BACKUP_DISABLE_DENIED",
      `Fehlgeschlagener Versuch, das Supabase Live-Backup zu deaktivieren (falscher Master-Schlüssel).`,
      `Ausgeführt von Admin @${admin.username}`,
      admin
    );
    return {
      success: false,
      error: "Falscher Master-Schlüssel! Die Live-Backup-Synchronisation bleibt aus Sicherheitsgründen AKTIV.",
    };
  }

  try {
    await setBackupEnabledState(false, `${admin.name} (@${admin.username})`);
    await logBackupEvent(
      "BACKUP_DISABLED",
      `Supabase Live-Backup wurde mit Master-Schlüssel DEAKTIVIERT.`,
      `Deaktiviert von ${admin.name} (@${admin.username})`,
      admin
    );
    const status = await getBackupStatusInternal();
    return { success: true, status };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Fehler beim Deaktivieren des Backups.",
    };
  }
}

/**
 * Schaltet die Live-Synchronisation wieder EIN und startet direkt einen Voll-Sync
 */
export async function enableBackupSync(): Promise<{
  success: boolean;
  status?: BackupStatusInfo;
  error?: string;
}> {
  const admin = await requireAdmin();
  if (!admin) {
    return { success: false, error: "Keine Berechtigung." };
  }

  try {
    await setBackupEnabledState(true, admin.username);
    await logBackupEvent(
      "BACKUP_ENABLED",
      `Supabase Live-Backup wurde wieder AKTIVIERT.`,
      `Aktiviert von ${admin.name} (@${admin.username})`,
      admin
    );

    // Direkt alle zwischenzeitlichen Änderungen nachziehen (falls konfiguriert)
    const preStatus = await getBackupStatusInternal();
    if (preStatus.configured) {
      await runFullBackupSync(false);
    }

    const status = await getBackupStatusInternal();
    return { success: true, status };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Fehler beim Aktivieren des Backups.",
    };
  }
}

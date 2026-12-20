/**
 * Physical device rack SQLite lease lock (METHODOLOGY.md §7.3).
 * Serializes Cadence A (weekly public) and Cadence B (on-demand) runs on each
 * physical device or desktop DUT so two benchmark sessions never collide.
 */

import { Database } from "bun:sqlite";

export interface DeviceLease {
  deviceId: string;
  owner: string;
  acquiredAtMs: number;
  expiresAtMs: number;
}

export class DeviceLeaseStore {
  private db: Database;

  constructor(dbPath: string) {
    this.db = new Database(dbPath, { create: true });
    this.db.run(`
      CREATE TABLE IF NOT EXISTS device_leases (
        device_id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        acquired_at_ms INTEGER NOT NULL,
        expires_at_ms INTEGER NOT NULL
      )
    `);
  }

  acquire(deviceId: string, owner: string, ttlMs = 30 * 60 * 1000): DeviceLease | null {
    const now = Date.now();
    const expiresAt = now + ttlMs;
    const tx = this.db.transaction(() => {
      this.db.run(`DELETE FROM device_leases WHERE device_id = ? AND expires_at_ms <= ?`, [
        deviceId,
        now,
      ]);
      const existing = this.db
        .query(`SELECT device_id, owner, acquired_at_ms, expires_at_ms FROM device_leases WHERE device_id = ?`)
        .get(deviceId) as
        | { device_id: string; owner: string; acquired_at_ms: number; expires_at_ms: number }
        | null;

      if (existing && existing.owner !== owner) {
        return null;
      }

      this.db.run(
        `INSERT INTO device_leases (device_id, owner, acquired_at_ms, expires_at_ms)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(device_id) DO UPDATE SET
           owner = excluded.owner,
           acquired_at_ms = excluded.acquired_at_ms,
           expires_at_ms = excluded.expires_at_ms`,
        [deviceId, owner, now, expiresAt],
      );

      return {
        deviceId,
        owner,
        acquiredAtMs: now,
        expiresAtMs: expiresAt,
      };
    });

    return tx();
  }

  release(deviceId: string, owner: string): boolean {
    const res = this.db.run(`DELETE FROM device_leases WHERE device_id = ? AND owner = ?`, [
      deviceId,
      owner,
    ]);
    return res.changes > 0;
  }

  close(): void {
    this.db.close();
  }
}

import type { Pool } from 'pg';
import type { PlatformSnapshot } from './platforms';

/** 三类平台共用一份 JSON 快照，启动时恢复，变化时串行写回。 */
export async function loadPlatformState(pool: Pool): Promise<PlatformSnapshot | null> {
  const result = await pool.query<{ data: PlatformSnapshot }>('SELECT data FROM platform_state WHERE id = 1');
  return result.rows[0]?.data ?? null;
}

export class PlatformStateWriter {
  private pending: PlatformSnapshot | null = null;
  private active: Promise<void> | null = null;

  constructor(private readonly pool: Pool) {}

  enqueue(snapshot: PlatformSnapshot): void {
    this.pending = snapshot;
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.active) return;
    this.active = (async () => {
      while (this.pending) {
        const snapshot = this.pending;
        this.pending = null;
        try {
          await this.pool.query(
            `INSERT INTO platform_state (id, data, updated_at) VALUES (1, $1::jsonb, now())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
            [JSON.stringify(snapshot)],
          );
        } catch (err) {
          console.error(`[platform] 保存平台状态失败：${err instanceof Error ? err.message : String(err)}`);
        }
      }
    })();
    try { await this.active; } finally { this.active = null; }
  }

  async flush(): Promise<void> {
    if (this.active) await this.active;
    if (this.pending) await this.pump();
  }
}

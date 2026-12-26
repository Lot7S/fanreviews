import type { Pool } from "pg";
import type { Store } from "express-rate-limit";
import { createHash } from "node:crypto";

export function sharedRateStore(pool: Pool, bucket: string, windowMs: number): Store {
  const hash = (key: string) => createHash("sha256").update(key).digest("hex");
  return {
    prefix: bucket,
    async increment(key) {
      const result = await pool.query(
        `INSERT INTO fanreviewz.rate_limits(bucket,key,hits,reset_at) VALUES($1,$2,1,clock_timestamp()+$3::double precision*interval '1 millisecond') ON CONFLICT(bucket,key) DO UPDATE SET hits=CASE WHEN fanreviewz.rate_limits.reset_at<=clock_timestamp() THEN 1 ELSE fanreviewz.rate_limits.hits+1 END,reset_at=CASE WHEN fanreviewz.rate_limits.reset_at<=clock_timestamp() THEN clock_timestamp()+$3::double precision*interval '1 millisecond' ELSE fanreviewz.rate_limits.reset_at END RETURNING hits,reset_at`,
        [bucket, hash(key), windowMs],
      );
      return { totalHits: result.rows[0].hits, resetTime: result.rows[0].reset_at };
    },
    async decrement(key) {
      await pool.query("UPDATE fanreviewz.rate_limits SET hits=greatest(hits-1,0) WHERE bucket=$1 AND key=$2 AND reset_at>clock_timestamp()", [bucket, hash(key)]);
    },
    async resetKey(key) {
      await pool.query("DELETE FROM fanreviewz.rate_limits WHERE bucket=$1 AND key=$2", [bucket, hash(key)]);
    },
  };
}

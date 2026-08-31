/**
 * Storage for normalised activities.
 *
 * In-memory placeholder keyed by userId -> Map(activityId -> Activity). Replace
 * with a real database (SQLite for a single user, Postgres for multi-user). Keep
 * the async interface so the swap is mechanical:
 *
 *   upsertMany(userId, activities) -> { created: Activity[], written: number }
 *   query(userId, filter)          -> Activity[]
 *   getById(userId, id)            -> Activity | null
 *   latestStartedAt(userId)        -> number   (epoch ms, 0 if empty)
 */
class InMemoryActivityRepository {
  #byUser = new Map();

  #bucket(userId) {
    let bucket = this.#byUser.get(userId);
    if (!bucket) {
      bucket = new Map();
      this.#byUser.set(userId, bucket);
    }
    return bucket;
  }

  async upsertMany(userId, activities) {
    const bucket = this.#bucket(userId);
    const created = [];
    for (const activity of activities) {
      if (!bucket.has(activity.id)) created.push(activity);
      bucket.set(activity.id, activity);
    }
    return { created, written: activities.length };
  }

  /**
   * @param {string} userId
   * @param {{ type?: string, from?: string, to?: string,
   *           limit?: number, offset?: number }} [filter]
   *        `limit` omitted means "no cap" — return every match.
   */
  async query(userId, filter = {}) {
    const { type, from, to, limit, offset = 0 } = filter;
    let rows = [...this.#bucket(userId).values()];

    if (type) rows = rows.filter((a) => a.type === type);
    if (from) {
      const fromMs = Date.parse(from);
      rows = rows.filter((a) => Date.parse(a.startedAt) >= fromMs);
    }
    if (to) {
      const toMs = Date.parse(to);
      rows = rows.filter((a) => Date.parse(a.startedAt) <= toMs);
    }

    rows.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    const end = limit == null ? undefined : offset + limit;
    return rows.slice(offset, end);
  }

  async getById(userId, id) {
    return this.#bucket(userId).get(id) ?? null;
  }

  async latestStartedAt(userId) {
    let latest = 0;
    for (const activity of this.#bucket(userId).values()) {
      const ts = Date.parse(activity.startedAt);
      if (Number.isFinite(ts) && ts > latest) latest = ts;
    }
    return latest;
  }
}

export const activityRepository = new InMemoryActivityRepository();

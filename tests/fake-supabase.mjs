// An in-memory stand-in for Supabase. Every test file runs in its own process,
// so each has its own copy. Call resetDb() at the start of a test.
export const db = { user: null, tables: {}, failing: new Set(), deletedLogins: [] };

export function resetDb({ user = null, tables = {}, failing = [] } = {}) {
  db.user = user;
  db.preview = undefined;
  db.feedback = undefined;
  db.tables = structuredClone(tables);
  db.deletedLogins = [];
  db.failing = new Set(failing); // e.g. "youdoyou_workspaces.select"
}

export const rows = (table) => db.tables[table] || [];

// SQL LIKE: % is anything, _ is any one character, \ makes the next one plain.
const likeToRegex = (pattern) =>
  new RegExp(
    `^${pattern.replace(/\\(.)|[\s\S]/g, (one, escaped) => {
      if (one === "%") return "[\\s\\S]*";
      if (one === "_") return "[\\s\\S]";
      return (escaped ?? one).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })}$`
  );

class Query {
  filters = [];
  action = "select";
  constructor(table) {
    this.table = table;
  }
  select() {
    return this;
  }
  delete() {
    this.action = "delete";
    return this;
  }
  upsert(values, { onConflict }) {
    this.action = "upsert";
    this.values = [values].flat();
    this.conflict = onConflict.split(",");
    return this;
  }
  eq(column, value) {
    this.filters.push((r) => r[column] === value);
    return this;
  }
  in(column, values) {
    this.filters.push((r) => values.includes(r[column]));
    return this;
  }
  like(column, pattern) {
    const rx = likeToRegex(pattern);
    this.filters.push((r) => rx.test(r[column]));
    return this;
  }
  order(column, { ascending = true } = {}) {
    this.sort = (a, b) =>
      String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1);
    return this;
  }
  maybeSingle() {
    this.single = true;
    return this;
  }
  run() {
    if (db.failing.has(`${this.table}.${this.action}`)) {
      return { data: null, error: { message: "the database is down" } };
    }
    const all = (db.tables[this.table] ??= []);
    const matches = (r) => this.filters.every((f) => f(r));
    if (this.action === "delete") {
      db.tables[this.table] = all.filter((r) => !matches(r));
      return { data: null, error: null };
    }
    if (this.action === "upsert") {
      for (const value of structuredClone(this.values)) {
        const old = all.find((r) => this.conflict.every((c) => r[c] === value[c]));
        if (old) Object.assign(old, value);
        else all.push(value);
      }
      return { data: null, error: null };
    }
    const found = structuredClone(all.filter(matches));
    if (this.sort) found.sort(this.sort);
    return { data: this.single ? (found[0] ?? null) : found, error: null };
  }
  then(resolve, reject) {
    return Promise.resolve()
      .then(() => this.run())
      .then(resolve, reject);
  }
}

const client = {
  from: (table) => new Query(table),
  auth: {
    getUser: async () => ({ data: { user: db.user }, error: null }),
    signOut: async () => ({ error: null }),
    admin: {
      deleteUser: async (id) => {
        db.deletedLogins.push(id);
        return { error: null };
      },
    },
  },
};

export const createSupabaseServerClient = async () => client;
export const createSupabaseAdminClient = () => ({ ...client, rpc: (name,args) => {
  if(name.startsWith("ydy_") && name!=="ydy_access" && db.feedback) return db.feedback(name,args);
  if(name !== "ydy_access") return vaultRpc(name,args);
  if(db.preview) return db.preview(name,args);
  return {data:{status:"active",enabled:true,limit:3,used:0,spentMicros:0,budgetMicros:0},error:null};
}});

// Mirror the RPC transaction boundary. One synchronous operation observes a
// single revision, and even late failures restore jobs, metadata and parts.
const JOBS = "youdoyou_workspaces";
const VAULTS = "youdoyou_vaults";
const PARTS = "youdoyou_vault_parts";
const LIZ = "__liz_memory__";
const queued = (id) => id.startsWith("__linkedin__:");
const ordinary = (id) => id !== LIZ && !queued(id);
const size = (v) => Buffer.byteLength(JSON.stringify(v));
const fail = (code) => { throw Object.assign(new Error("transaction failed"), { code }); };
const check = (action) => { if (db.failing.has(action)) fail("unavailable"); };

function vaultRpc(name, args) {
  const before = structuredClone(db.tables);
  try {
    return { data: transaction(name, args), error: null };
  } catch (error) {
    db.tables = before;
    return { data: null, error };
  }
}

function transaction(name, {
  p_user_id: user, p_version: version, p_offset: offset, p_batch: batch,
  p_part: part, p_last: last, p_patch: patch, p_jobs: posted, p_remove: remove,
}) {
  check(name);
  const own = (table) => rows(table).filter((r) => r.user_id === user);
  const drop = (table, match = () => true) => {
    check(table + ".delete");
    if (db.tables[table]) db.tables[table] = rows(table).filter((r) => r.user_id !== user || !match(r));
  };
  const now = new Date().toISOString();
  const upsert = (id, payload) => {
    check(JOBS + ".upsert");
    const updated_at = ordinary(id) ? payload.updatedAt ?? now : now;
    new Query(JOBS).upsert({ id, user_id: user, payload, updated_at }, { onConflict: "user_id,id" }).run();
  };
  let v = own(VAULTS)[0];
  if (version && v?.version !== version) fail("PT409");
  if (name === "youdoyou_clear_career_data") {
    for (const table of [JOBS, VAULTS, PARTS]) drop(table);
    if (!version) drop("youdoyou_usage");
    return true;
  }
  if (!v) {
    v = { user_id: user };
    (db.tables[VAULTS] ??= []).push(v);
  }
  v.version ??= crypto.randomUUID();
  v.created_at ??= now;

  const checkStorage = () => {
    const all = own(JOBS);
    const queue = all.filter((r) => queued(r.id));
    const bytes = (list) => list.reduce((n, r) => n + size(r.payload) + Buffer.byteLength(r.id), 0);
    const profile = size(v.master_resume ?? null) + size(v.board_cards ?? []);
    const staged = own(PARTS).reduce((n, p) => n + size(p.jobs), 0);
    if (queue.length > 300 || bytes(queue) > 2097152 ||
        all.filter((r) => ordinary(r.id)).length > 500 ||
        all.some((r) => bytes([r]) > 524288) ||
        profile + bytes(all.filter((r) => r.id === LIZ)) > 1048576 ||
        bytes(all) + profile + staged > 8388608) fail("PT413");
  };

  if (name === "youdoyou_read_vault") {
    check(VAULTS + ".select");
    check(JOBS + ".select");
    const jobs = own(JOBS).filter((r) => ordinary(r.id)).sort((a, b) =>
      b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id));
    let bytes = 0;
    const workspaces = [];
    for (const r of jobs.slice(offset)) {
      bytes += size(r.payload) + Buffer.byteLength(r.id);
      if (bytes > 2097152) break;
      workspaces.push(r.payload);
    }
    const end = offset + workspaces.length;
    return {
      version: v.version, workspaces, nextOffset: end < jobs.length ? end : null,
      vaultCreatedAt: offset ? undefined : v.created_at,
      vault: offset ? undefined : {
        onboardingCompleted: !!v.onboarding_completed, masterResume: v.master_resume ?? null,
        boardCards: v.board_cards ?? [], updatedAt: v.updated_at ?? null,
      },
      lizMemory: own(JOBS).find((r) => r.id === LIZ)?.payload.entries ?? [],
    };
  }

  if (name === "youdoyou_update_queue") {
    drop(JOBS, (r) => queued(r.id) && remove.includes(r.id));
    for (const { id, payload } of posted) if (queued(id)) upsert(id, payload);
    checkStorage();
    return true;
  }

  if (name !== "youdoyou_save_vault") fail("unknown rpc");
  if (!part) drop(PARTS);
  const parts = own(PARTS).filter((p) => p.batch === batch);
  if (part !== parts.length) fail("PT409");
  if (!last) {
    (db.tables[PARTS] ??= []).push({ user_id: user, batch, part, jobs: patch.workspaces });
    checkStorage();
    return { staged: true };
  }
  drop(PARTS);
  check(VAULTS + ".upsert");
  if ("masterResume" in patch) v.master_resume = patch.masterResume;
  if ("boardCards" in patch) v.board_cards = patch.boardCards;
  if ("onboardingCompleted" in patch) v.onboarding_completed = patch.onboardingCompleted;
  v.version = crypto.randomUUID();
  v.updated_at = now;
  drop(JOBS, (r) => ordinary(r.id) && patch.deletedIds?.includes(r.id));
  for (const job of parts.flatMap((p) => p.jobs).concat(patch.workspaces)) {
    if (ordinary(job.id)) upsert(job.id, job);
  }
  if (patch.lizMemory?.length) upsert(LIZ, { entries: patch.lizMemory });
  else if (patch.lizMemory) drop(JOBS, (r) => r.id === LIZ);
  checkStorage();
  return { version: v.version, savedAt: now };
}

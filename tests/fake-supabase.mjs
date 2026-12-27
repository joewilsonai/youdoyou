// An in-memory stand-in for Supabase. Every test file runs in its own process,
// so each has its own copy. Call resetDb() at the start of a test.
export const db = { user: null, tables: {}, failing: new Set(), deletedLogins: [] };

export function resetDb({ user = null, tables = {}, failing = [] } = {}) {
  db.user = user;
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
export const createSupabaseAdminClient = () => client;

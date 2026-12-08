import type {
  EventStore,
  EventStoreDocRef,
  EventStoreSnapshot,
  EventStoreTransaction,
} from "../../lib/event-page-repository";

/**
 * Firestore simulado en memoria para las pruebas de los repositorios del admin (eventos y usuarios). Cada
 * transacción anota la versión de lo que lee y, al confirmar, si otra transacción cambió algo de eso, se anula y se
 * reintenta (como el SDK de Firebase con contención). Las consultas se releen al confirmar. Igual que Firestore,
 * exige leer antes de escribir y rechaza valores undefined. Nunca se usa un proyecto real (R3).
 */

export type Data = Record<string, unknown>;
type StoredDoc = { data: Data; version: number };
type Write =
  | { type: "set"; path: string; data: Data; merge: boolean }
  | { type: "update"; path: string; data: Data }
  | { type: "delete"; path: string };
type CommitHook = (info: { transaction: number; attempt: number }) => Promise<void> | void;

const MAX_ATTEMPTS = 5;
/** Marca de FieldValue.increment: `increment(n)` devuelve { __increment: n } y se resuelve al confirmar. */
const INCREMENT = "__increment";

/** Igual que FieldValue.increment(n) del SDK, para los mocks que lo necesitan. */
export function fieldIncrement(amount: number): Record<typeof INCREMENT, number> {
  return { [INCREMENT]: amount };
}

function isIncrement(value: unknown): value is Record<typeof INCREMENT, number> {
  return typeof value === "object" && value !== null && INCREMENT in value;
}

/** Sustituye las marcas de incremento por el valor guardado más el incremento, como hace Firestore al confirmar. */
function resolveIncrements(data: Data, base: Data): Data {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      isIncrement(value) ? Number(base[key] ?? 0) + value[INCREMENT] : value,
    ]),
  );
}

class FakeDocRef implements EventStoreDocRef {
  constructor(
    private readonly db: FakeFirestore,
    readonly collectionPath: string,
    readonly id: string,
  ) {}

  get path() {
    return `${this.collectionPath}/${this.id}`;
  }

  /** Lectura suelta, fuera de transacción. */
  async get(): Promise<EventStoreSnapshot> {
    await Promise.resolve();
    return snapshotOf(this.id, this.db.peek(this.path));
  }
}

/** Como Firestore: un id no puede ser vacío, «.», «..», contener «/» ni tener la forma reservada __x__. */
function assertValidDocId(id: string): string {
  if (id === "" || id === "." || id === ".." || id.includes("/") || /^__.*__$/.test(id)) {
    throw new Error(`Firestore rechaza el id de documento «${id}».`);
  }
  return id;
}

function assertNoUndefined(value: unknown, path: string): void {
  if (value === undefined) {
    throw new Error(`Firestore no admite undefined (${path}).`);
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoUndefined(entry, `${path}.${index}`));
  } else if (value !== null && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      assertNoUndefined(entry, `${path}.${key}`);
    }
  }
}

function snapshotOf(id: string, doc: StoredDoc | undefined): EventStoreSnapshot {
  return {
    id,
    exists: doc !== undefined,
    data: () => (doc ? structuredClone(doc.data) : undefined),
  };
}

type FakeQuerySnapshot = { readonly empty: boolean; readonly docs: readonly EventStoreSnapshot[] };
type Found = { id: string; path: string; doc: StoredDoc };

function querySnapshotOf(found: Found[]): FakeQuerySnapshot {
  return { empty: found.length === 0, docs: found.map(({ id, doc }) => snapshotOf(id, doc)) };
}

/** Qué documentos, y en qué versión, devolvió una consulta: si cambia, la lectura quedó obsoleta. */
function signatureOf(found: Found[]) {
  return JSON.stringify(found.map(({ path, doc }) => [path, doc.version]));
}

/** Colección con filtros de igualdad (`where(campo, "==", valor)`), los que usa el repositorio de usuarios. */
export class FakeQuery {
  constructor(
    private readonly db: FakeFirestore,
    readonly collectionPath: string,
    private readonly filters: ReadonlyArray<{ field: string; value: unknown }> = [],
    private readonly ordering: ReadonlyArray<{ field: string; direction: "asc" | "desc" }> = [],
    private readonly maxResults?: number,
    private readonly cursorId?: string,
  ) {}

  where(field: string, _op: "==", value: unknown): FakeQuery {
    return new FakeQuery(this.db, this.collectionPath, [...this.filters, { field, value }], this.ordering, this.maxResults, this.cursorId);
  }

  orderBy(field: string, direction: "asc" | "desc"): FakeQuery {
    return new FakeQuery(this.db, this.collectionPath, this.filters, [...this.ordering, { field, direction }], this.maxResults, this.cursorId);
  }

  limit(maxResults: number): FakeQuery {
    return new FakeQuery(this.db, this.collectionPath, this.filters, this.ordering, maxResults, this.cursorId);
  }

  startAfter(snapshot: EventStoreSnapshot): FakeQuery {
    return new FakeQuery(this.db, this.collectionPath, this.filters, this.ordering, this.maxResults, snapshot.id);
  }

  async get(): Promise<FakeQuerySnapshot> {
    await Promise.resolve();
    return querySnapshotOf(this.db.matching(this));
  }

  accepts(data: Data) {
    return this.filters.every(({ field, value }) => data[field] === value);
  }

  apply(found: Found[]) {
    let ordered = [...found];
    if (this.ordering.length) {
      ordered.sort((a, b) => {
        for (const { field, direction } of this.ordering) {
          const av = a.doc.data[field];
          const bv = b.doc.data[field];
          const left = av instanceof Date ? av.getTime() : String(av ?? "");
          const right = bv instanceof Date ? bv.getTime() : String(bv ?? "");
          const compared = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
          if (compared !== 0) return direction === "asc" ? compared : -compared;
        }
        return a.id.localeCompare(b.id);
      });
    }
    if (this.cursorId) {
      const cursor = ordered.findIndex(({ id }) => id === this.cursorId);
      if (cursor >= 0) ordered = ordered.slice(cursor + 1);
    }
    return this.maxResults === undefined ? ordered : ordered.slice(0, this.maxResults);
  }
}

class FakeTransaction implements EventStoreTransaction {
  readonly reads = new Map<string, number>();
  /** Consultas leídas y lo que devolvieron: al confirmar se releen y, si cambió el resultado, se anula. */
  readonly queries: Array<{ query: FakeQuery; signature: string }> = [];
  readonly writes: Write[] = [];

  constructor(private readonly db: FakeFirestore) {}

  get(ref: EventStoreDocRef): Promise<EventStoreSnapshot>;
  get(query: FakeQuery): Promise<FakeQuerySnapshot>;
  async get(target: EventStoreDocRef | FakeQuery): Promise<EventStoreSnapshot | FakeQuerySnapshot> {
    if (this.writes.length) {
      throw new Error("Firestore exige ejecutar todas las lecturas antes de las escrituras.");
    }
    // Cede el turno: dos transacciones concurrentes intercalan sus lecturas como en la red.
    await Promise.resolve();
    if (target instanceof FakeQuery) {
      const found = this.db.matching(target);
      this.queries.push({ query: target, signature: signatureOf(found) });
      return querySnapshotOf(found);
    }
    const { path, id } = asFakeRef(target);
    if (!this.reads.has(path)) {
      this.reads.set(path, this.db.versionOf(path));
    }
    return snapshotOf(id, this.db.peek(path));
  }

  set(ref: EventStoreDocRef, data: Data, options?: { merge: true }) {
    const path = asFakeRef(ref).path;
    assertNoUndefined(data, path);
    this.writes.push({ type: "set", path, data: structuredClone(data), merge: options?.merge === true });
    return this;
  }

  /** Como Firestore: solo actualiza campos del documento existente (la comprobación de existencia va al confirmar). */
  update(ref: EventStoreDocRef, data: Data) {
    const path = asFakeRef(ref).path;
    assertNoUndefined(data, path);
    this.writes.push({ type: "update", path, data: structuredClone(data) });
    return this;
  }

  /** Equivalente a FieldValue.increment del SDK. */
  increment(amount: number) {
    return fieldIncrement(amount);
  }

  delete(ref: EventStoreDocRef) {
    this.writes.push({ type: "delete", path: asFakeRef(ref).path });
    return this;
  }

  isStale() {
    return (
      [...this.reads].some(([path, version]) => this.db.versionOf(path) !== version) ||
      this.queries.some(({ query, signature }) => signatureOf(this.db.matching(query)) !== signature)
    );
  }
}

function asFakeRef(ref: EventStoreDocRef): FakeDocRef {
  if (!(ref instanceof FakeDocRef)) {
    throw new Error("Referencia ajena al Firestore simulado.");
  }
  return ref;
}

export class FakeFirestore implements EventStore {
  private readonly docs = new Map<string, StoredDoc>();
  private readonly tombstones = new Map<string, number>();
  private clock = 0;
  private autoIds = 0;
  private transactions = 0;
  /** Transacciones confirmadas que escribieron algo, con sus escrituras (cada una es atómica). */
  readonly commits: Array<{ transaction: number; writes: Array<Pick<Write, "type" | "path">> }> = [];
  /** Intentos anulados por conflicto (y reintentados). */
  aborts = 0;
  beforeCommit?: CommitHook;

  /** Referencia por ruta completa («colección/id»), como db.doc() del SDK. */
  doc(path: string) {
    const cut = path.lastIndexOf("/");
    return new FakeDocRef(this, path.slice(0, cut), assertValidDocId(path.slice(cut + 1)));
  }

  collection(collectionPath: string) {
    const all = new FakeQuery(this, collectionPath);
    return {
      // Sin id, como en Firestore: id automático y único.
      doc: (id?: string) =>
        new FakeDocRef(this, collectionPath, id === undefined ? `auto-${++this.autoIds}` : assertValidDocId(id)),
      where: (field: string, op: "==", value: unknown) => all.where(field, op, value),
      orderBy: (field: string, direction: "asc" | "desc") => all.orderBy(field, direction),
      limit: (maxResults: number) => all.limit(maxResults),
      startAfter: (snapshot: EventStoreSnapshot) => all.startAfter(snapshot),
      get: () => all.get(),
    };
  }

  /** Documentos directos de la colección de la consulta que cumplen sus filtros, con su versión actual. */
  matching(query: FakeQuery): Found[] {
    const prefix = `${query.collectionPath}/`;
    const found = [...this.docs.entries()]
      .filter(
        ([path, doc]) =>
          path.startsWith(prefix) && !path.slice(prefix.length).includes("/") && query.accepts(doc.data),
      )
      .map(([path, doc]) => ({ id: path.slice(prefix.length), path, doc }));
    return query.apply(found);
  }

  async runTransaction<T>(fn: (tx: FakeTransaction) => Promise<T>): Promise<T> {
    const transaction = ++this.transactions;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const tx = new FakeTransaction(this);
      // Si el callback lanza, la transacción se anula: no se aplica ninguna de sus escrituras.
      const result = await fn(tx);
      await this.beforeCommit?.({ transaction, attempt });
      if (tx.isStale()) {
        this.aborts += 1;
        continue;
      }
      this.apply(transaction, tx.writes);
      return result;
    }
    throw new Error("ABORTED: demasiada contención.");
  }

  versionOf(path: string) {
    return this.docs.get(path)?.version ?? this.tombstones.get(path) ?? 0;
  }

  peek(path: string) {
    return this.docs.get(path);
  }

  /** Escritura directa, fuera de transacción, para preparar escenarios (datos ya guardados). */
  put(collectionPath: string, id: string, data: Data) {
    this.docs.set(`${collectionPath}/${id}`, { data: structuredClone(data), version: ++this.clock });
  }

  read(collectionPath: string, id: string): Data | undefined {
    const doc = this.docs.get(`${collectionPath}/${id}`);
    return doc ? structuredClone(doc.data) : undefined;
  }

  ids(collectionPath: string) {
    const prefix = `${collectionPath}/`;
    return [...this.docs.keys()].filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length));
  }

  private apply(transaction: number, writes: Write[]) {
    // Un update sobre un documento inexistente anula la transacción entera: se comprueba antes de escribir nada.
    for (const write of writes) {
      if (write.type === "update" && !this.docs.has(write.path)) {
        throw new Error(`Firestore no encuentra el documento ${write.path} para actualizarlo.`);
      }
    }
    for (const write of writes) {
      if (write.type === "delete") {
        this.docs.delete(write.path);
        this.tombstones.set(write.path, ++this.clock);
        continue;
      }
      // set sin merge reemplaza el documento; set con merge y update solo cambian los campos escritos.
      const current = this.docs.get(write.path)?.data ?? {};
      const base = write.type === "update" || (write.type === "set" && write.merge) ? current : {};
      this.docs.set(write.path, { data: { ...base, ...resolveIncrements(write.data, base) }, version: ++this.clock });
    }
    // Una transacción de solo lectura no escribe nada: no cuenta como escritura efectiva.
    if (writes.length) {
      this.commits.push({ transaction, writes: writes.map(({ type, path }) => ({ type, path })) });
    }
  }
}

import { Database } from 'bun:sqlite'

/* A tiny stand-in for the D1 binding backed by in-memory SQLite, so Worker
   code can be exercised for real without Miniflare. Only the query surface the
   Worker uses is implemented: prepare → bind → first/all/run, plus batch. */

type Statement = {
  bind: (...values: unknown[]) => Statement
  first: () => Promise<unknown>
  all: () => Promise<{ results: unknown[]; success: true; meta: object }>
  run: () => Promise<{ success: true; meta: object }>
}

export class SqliteD1 {
  constructor(private readonly database: Database) {}

  prepare(sql: string): Statement {
    const build = (values: unknown[]): Statement => ({
      bind: (...next: unknown[]) => build(next),
      first: async () =>
        this.database.prepare(sql).get(...(values as never[])) ?? null,
      all: async () => ({
        results: this.database.prepare(sql).all(...(values as never[])),
        success: true,
        meta: {},
      }),
      run: async () => {
        this.database.prepare(sql).run(...(values as never[]))
        return { success: true, meta: {} }
      },
    })
    return build([])
  }

  batch = async (statements: Statement[]) =>
    Promise.all(statements.map((statement) => statement.run()))

  exec = async (sql: string) => {
    this.database.exec(sql)
    return { count: 0, duration: 0 }
  }
}

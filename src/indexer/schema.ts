/**
 * Index schema (spec §3.4). Pure data, no model calls.
 *
 * Every array element must carry provenance (file + line). If an extractor
 * cannot attach a file and line to a fact, it must not emit the fact.
 */

export type Liveness = "live" | "dormant" | "probably_dead" | "unknown";
export type EntrypointKind = "http" | "queue" | "schedule" | "cli" | "event";
export type EgressKind = "http" | "db" | "queue" | "sdk";
export type EdgeKind = "import" | "call";
export type DataSource = "migration" | "orm" | "sql_literal";

export interface Meta {
  repo_path: string;
  commit_sha: string;
  indexed_at: string;
  loc_by_language: Record<string, number>;
  duration_ms: number;
}

export interface ErrorRecord {
  extractor: string;
  file: string;
  message: string;
}

export interface ExcludedRecord {
  pattern: string;
  file_count: number;
}

export interface Module {
  id: string;
  path: string;
  language: string;
  loc: number;
  liveness: Liveness;
  last_commit_days: number | null;
  commits_12mo: number;
  authors: string[];
}

export interface Symbol {
  id: string;
  module_id: string;
  kind: string;
  name: string;
  file: string;
  line_start: number;
  line_end: number;
}

export interface CallSite {
  file: string;
  line: number;
}

export interface Edge {
  from_module: string;
  to_module: string;
  kind: EdgeKind;
  sites: CallSite[];
}

export interface Entrypoint {
  id: string;
  kind: EntrypointKind;
  descriptor: string;
  module_id: string;
  file: string;
  line: number;
}

export interface Egress {
  id: string;
  kind: EgressKind;
  target: string;
  module_id: string;
  file: string;
  line: number;
  confidence: string;
}

export interface DataEntity {
  table: string;
  columns: string[];
  source: DataSource;
  file: string;
  line: number;
}

export interface ConfigRef {
  file: string;
  line: number;
}

export interface ConfigKey {
  key: string;
  default: string | null;
  read_at: ConfigRef[];
  set_at: ConfigRef[];
}

export interface Dependency {
  name: string;
  version: string;
  manifest_file: string;
  scope: string;
}

export interface TestFile {
  file: string;
  targets_modules: string[];
}

export interface Index {
  meta: Meta;
  errors: ErrorRecord[];
  excluded: ExcludedRecord[];
  modules: Module[];
  symbols: Symbol[];
  edges: Edge[];
  entrypoints: Entrypoint[];
  egress: Egress[];
  data: DataEntity[];
  config: ConfigKey[];
  dependencies: Dependency[];
  tests: TestFile[];
}

export function emptyIndex(meta: Meta): Index {
  return {
    meta,
    errors: [],
    excluded: [],
    modules: [],
    symbols: [],
    edges: [],
    entrypoints: [],
    egress: [],
    data: [],
    config: [],
    dependencies: [],
    tests: [],
  };
}

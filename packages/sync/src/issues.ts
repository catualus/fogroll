/**
 * Problems found while building a snapshot.
 *
 * An error blocks the snapshot from being written (the previous good one stays in place).
 * A warning is reported for a maintainer to look at, but the snapshot is still usable.
 */
export type IssueLevel = "error" | "warning";

export interface Issue {
  level: IssueLevel;
  /** Stable, greppable identifier, e.g. `perk.unknown-owner`. */
  code: string;
  message: string;
}

export class IssueLog {
  readonly issues: Issue[] = [];

  error(code: string, message: string): void {
    this.issues.push({ level: "error", code, message });
  }

  warn(code: string, message: string): void {
    this.issues.push({ level: "warning", code, message });
  }

  get errors(): Issue[] {
    return this.issues.filter((i) => i.level === "error");
  }

  get warnings(): Issue[] {
    return this.issues.filter((i) => i.level === "warning");
  }
}
